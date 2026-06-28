import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  defaultUserPreferences,
  type EvidenceCitation,
  type ModelCapability,
  type PolicyProfile,
  type ProviderAccount,
  type TaskQuality,
  type TaskType,
  type UserPreferences
} from "../schema/contracts.js";
import { POLICY_VERSION, SCHEMA_VERSION } from "../schema/version.js";

type JsonRecord = Record<string, unknown>;

export interface ImportOptions {
  createdAt?: string;
  profileId?: string;
  sourcePath?: string;
  userPreferences?: UserPreferences;
  includeProviderTemplate?: boolean;
}

const TASK_CATEGORY_CANDIDATES: Record<TaskType, string[]> = {
  summarisation: ["summarisation", "summary", "adversarial_summary"],
  coding: ["coding", "code"],
  frontend_design: ["frontend_design", "web_artifact", "coding"],
  long_context: ["long_context", "context_scale"],
  private_sensitive: ["summarisation", "reasoning", "instruction_following"],
  general_chat: ["reasoning", "instruction_following", "summarisation"]
};

export async function resolveBenchmarkPayloadPath(inputPath: string): Promise<string> {
  const stats = await stat(inputPath);
  if (stats.isDirectory()) {
    return path.join(inputPath, "leaderboard_payload.json");
  }
  return inputPath;
}

export async function importBenchmarkArtifact(
  inputPath: string,
  options: ImportOptions = {}
): Promise<PolicyProfile> {
  const payloadPath = await resolveBenchmarkPayloadPath(inputPath);
  const payload = JSON.parse(await readFile(payloadPath, "utf8")) as JsonRecord;
  return importLeaderboardPayload(payload, {
    ...options,
    sourcePath: options.sourcePath ?? payloadPath
  });
}

export function importLeaderboardPayload(
  payload: JsonRecord,
  options: ImportOptions = {}
): PolicyProfile {
  const run = asRecord(payload.run);
  const machine = asRecord(payload.machine);
  const summary = asRecord(payload.summary);
  const modelSummaries = asArray(summary.models).filter(isRecord);
  const runId = stringValue(run.run_id) ?? "unknown-run";
  const createdAt = options.createdAt ?? new Date().toISOString();
  const providerTemplate =
    options.includeProviderTemplate === false ? [] : defaultProviderAccounts();

  return {
    schema_version: SCHEMA_VERSION,
    policy_version: POLICY_VERSION,
    profile_id: options.profileId ?? `profile-${runId}`,
    created_at: createdAt,
    source: {
      kind: "metis_leaderboard_payload",
      path: options.sourcePath,
      payload_version: stringValue(payload.payload_version),
      metis_version: stringValue(payload.metis_version),
      run_id: runId,
      suite_dir: stringValue(run.suite_dir),
      suite_version: stringValue(run.suite_version)
    },
    machine: {
      fingerprint_id: stringValue(machine.fingerprint_id),
      cpu: stringValue(machine.cpu),
      ram_total_gb: numberValue(machine.ram_total_gb),
      gpus: asArray(machine.gpus).filter(isRecord),
      os: stringValue(machine.os)
    },
    models: modelSummaries.map((model) =>
      modelCapabilityFromSummary(payload, model, options.sourcePath)
    ),
    provider_accounts: providerTemplate,
    user_preferences: options.userPreferences ?? defaultUserPreferences(),
    notes: buildProfileNotes(payload)
  };
}

export function defaultProviderAccounts(): ProviderAccount[] {
  return [
    {
      schema_version: SCHEMA_VERSION,
      provider: "anthropic",
      status: "not_configured",
      default_model: "claude-sonnet-4-6",
      models: [
        {
          id: "claude-sonnet-4-6",
          display_name: "Claude Sonnet 4.6",
          quality_tier: "frontier",
          context_window_tokens: 200000,
          available: true,
          notes: "Template only. Mark the provider connected in the profile when the user has access."
        }
      ],
      evidence: [
        {
          id: "provider-template:anthropic",
          source_type: "policy_rule",
          source: "metis-policy provider template",
          summary: "Provider account is seeded as not_configured so routing never assumes live cloud access."
        }
      ]
    }
  ];
}

function modelCapabilityFromSummary(
  payload: JsonRecord,
  model: JsonRecord,
  sourcePath?: string
): ModelCapability {
  const run = asRecord(payload.run);
  const summary = asRecord(payload.summary);
  const machine = asRecord(payload.machine);
  const verification = asRecord(payload.verification);
  const eligibility = asRecord(payload.eligibility);
  const backend = asRecord(run.backend);
  const options = asRecord(run.options);
  const modelId = stringValue(model.model) ?? "unknown-model";
  const runId = stringValue(run.run_id) ?? "unknown-run";
  const backendName = stringValue(backend.name);
  const categoryMeans = numericMap(asRecord(model.category_means));
  const saturation = asRecord(summary.saturation);
  const perModelSaturation = asRecord(asRecord(saturation.per_model)[modelId]);
  const saturated = booleanValue(perModelSaturation.saturated) ?? false;
  const judgePending = numberValue(eligibility.pending_judge) ?? 0;
  const contextWindow = numberValue(options.num_ctx);
  const source = `Metis Benchmark leaderboard payload ${runId}`;
  const evidence: EvidenceCitation[] = [];

  const addEvidence = (
    metric: string,
    value: string | number | boolean | undefined,
    summaryText: string,
    unit?: string
  ): string => {
    const id = `benchmark:${runId}:${modelId}:${metric}`;
    evidence.push({
      id,
      source_type: "benchmark_payload",
      source,
      source_path: sourcePath,
      run_id: runId,
      model_id: modelId,
      metric,
      value,
      unit,
      summary: summaryText
    });
    return id;
  };

  const meanQuality = numberValue(model.mean_quality);
  const coverage90 = numberValue(model.coverage_90);
  if (meanQuality !== undefined) {
    addEvidence(
      "mean_quality",
      meanQuality,
      `${modelId} mean quality ${formatScore(meanQuality)} on imported Metis suite.`
    );
  }
  if (coverage90 !== undefined) {
    addEvidence(
      "coverage_90",
      coverage90,
      `${modelId} coverage@0.90 ${formatScore(coverage90)} on imported Metis suite.`
    );
  }
  for (const [category, score] of Object.entries(categoryMeans)) {
    addEvidence(
      `category_mean.${category}`,
      score,
      `${modelId} ${category} category mean ${formatScore(score)}.`
    );
  }

  const decodeTps = numberValue(model.mean_decode_tps);
  if (decodeTps !== undefined) {
    addEvidence(
      "mean_decode_tps",
      decodeTps,
      `${modelId} mean decode speed ${decodeTps.toFixed(2)} tok/s on this hardware.`,
      "tok/s"
    );
  }
  const vramPeak = numberValue(model.mean_vram_peak_mb);
  if (vramPeak !== undefined) {
    addEvidence(
      "mean_vram_peak_mb",
      vramPeak,
      `${modelId} mean peak VRAM ${vramPeak.toFixed(0)} MB.`,
      "MB"
    );
  }
  const energyJ = numberValue(model.mean_energy_j);
  if (energyJ !== undefined) {
    addEvidence(
      "mean_energy_j",
      energyJ,
      `${modelId} mean measured energy ${energyJ.toFixed(0)} J per generation.`,
      "J"
    );
  }
  if (contextWindow !== undefined) {
    addEvidence(
      "context_window_tokens",
      contextWindow,
      `${modelId} was benchmarked with num_ctx ${contextWindow}.`,
      "tokens"
    );
  }
  addEvidence(
    "raw_outputs_excluded",
    booleanValue(asRecord(payload.privacy).raw_outputs_excluded) ?? true,
    "Imported payload excludes raw model outputs and records.jsonl by design."
  );
  if (saturated) {
    addEvidence(
      "saturated_benchmark",
      true,
      "Imported benchmark result is saturated; treat it as bounded suite evidence, not a general intelligence ratio."
    );
  }
  if (verification.artifact_sha256) {
    addEvidence(
      "artifact_hashes",
      Object.keys(asRecord(verification.artifact_sha256)).length,
      "Payload includes artifact hashes for tamper-evident benchmark evidence."
    );
  }

  const caveats = buildModelCaveats(payload, categoryMeans, saturated, judgePending);
  const frontendRisk =
    categoryMeans.frontend_design !== undefined || categoryMeans.web_artifact !== undefined
      ? "measured"
      : judgePending > 0
        ? "needs_judge"
        : "not_measured";

  return {
    schema_version: SCHEMA_VERSION,
    id: modelId,
    display_name: modelId,
    kind: inferModelKind(backendName, modelId),
    runtime: backendName,
    available: true,
    context_window_tokens: contextWindow,
    quality: {
      mean: meanQuality,
      coverage_90: coverage90,
      by_task_type: buildTaskQualities(categoryMeans, evidence),
      benchmark_categories: categoryMeans
    },
    performance: {
      mean_decode_tps: decodeTps,
      mean_prefill_tps: numberValue(model.mean_prefill_tps),
      mean_ttft_s: numberValue(model.mean_ttft_s),
      mean_wall_s: numberValue(model.mean_wall_s),
      mean_output_tokens: numberValue(model.mean_output_tokens),
      mean_prompt_tokens: numberValue(model.mean_prompt_tokens)
    },
    hardware: {
      gpu_names: asArray(machine.gpus)
        .filter(isRecord)
        .map((gpu) => stringValue(gpu.name))
        .filter((name): name is string => Boolean(name)),
      vram_peak_mb: vramPeak,
      energy_j: energyJ
    },
    cost: {
      price_source: energyJ !== undefined ? "benchmark_energy_only" : "not_configured",
      local_energy_j_per_task: energyJ
    },
    risks: {
      context_spill: "unknown",
      frontend_visual_judgement: frontendRisk,
      saturated_benchmark: saturated,
      caveats
    },
    evidence
  };
}

function buildTaskQualities(
  categoryMeans: Record<string, number>,
  evidence: EvidenceCitation[]
): Partial<Record<TaskType, TaskQuality>> {
  const result: Partial<Record<TaskType, TaskQuality>> = {};
  for (const task of Object.keys(TASK_CATEGORY_CANDIDATES) as TaskType[]) {
    result[task] = qualityForTask(task, categoryMeans, evidence);
  }
  return result;
}

function qualityForTask(
  task: TaskType,
  categoryMeans: Record<string, number>,
  evidence: EvidenceCitation[]
): TaskQuality {
  for (const category of TASK_CATEGORY_CANDIDATES[task]) {
    const score = categoryMeans[category];
    if (score !== undefined) {
      const exactMatch = category === task || category === "web_artifact";
      return {
        score: exactMatch ? score : Math.max(0, score - 0.04),
        status: exactMatch ? "measured" : "inferred",
        source_category: category,
        caveat: exactMatch
          ? undefined
          : `Using ${category} evidence as a proxy for ${task}.`,
        evidence_id: evidence.find((item) => item.metric === `category_mean.${category}`)?.id
      };
    }
  }
  return {
    status: "missing",
    caveat: `No imported benchmark category maps cleanly to ${task}.`
  };
}

function buildModelCaveats(
  payload: JsonRecord,
  categoryMeans: Record<string, number>,
  saturated: boolean,
  judgePending: number
): string[] {
  const run = asRecord(payload.run);
  const eligibility = asRecord(payload.eligibility);
  const warnings = asArray(eligibility.warnings).filter(isString);
  const caveats = [...warnings];
  const suiteDir = stringValue(run.suite_dir);
  if (suiteDir === "v1" || suiteDir === "v2") {
    caveats.push("v1/v2 evidence is useful for local coverage but limited for frontier headroom.");
  }
  if (saturated) {
    caveats.push("Saturated benchmark results are bounded suite evidence, not a general model intelligence ratio.");
  }
  if (judgePending > 0) {
    caveats.push(`${judgePending} judgement-needed score row(s) were pending in the imported payload.`);
  }
  if (categoryMeans.web_artifact === undefined && categoryMeans.frontend_design === undefined) {
    caveats.push("Frontend visual quality is not directly measured in this payload.");
  }
  return Array.from(new Set(caveats));
}

function buildProfileNotes(payload: JsonRecord): string[] {
  const privacy = asRecord(payload.privacy);
  const eligibility = asRecord(payload.eligibility);
  const notes = [
    stringValue(privacy.note) ??
      "Imported Metis Benchmark payload excludes raw prompts and model outputs.",
    "Provider accounts are editable profile state; import does not assume live cloud access."
  ];
  for (const warning of asArray(eligibility.warnings).filter(isString)) {
    notes.push(`Eligibility warning: ${warning}`);
  }
  for (const blocker of asArray(eligibility.blockers).filter(isString)) {
    notes.push(`Eligibility blocker: ${blocker}`);
  }
  return notes;
}

function inferModelKind(backendName: string | undefined, modelId: string): "local" | "cloud" {
  const backend = (backendName ?? "").toLowerCase();
  const model = modelId.toLowerCase();
  if (backend.includes("ollama") || model.includes("gguf") || model.includes("qwen")) {
    return "local";
  }
  if (
    backend.includes("api") ||
    backend.includes("anthropic") ||
    backend.includes("openai") ||
    backend.includes("gemini")
  ) {
    return "cloud";
  }
  return "local";
}

function formatScore(value: number): string {
  return value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

function numericMap(record: JsonRecord): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(record)) {
    const num = numberValue(value);
    if (num !== undefined) {
      out[key] = num;
    }
  }
  return out;
}

function asRecord(value: unknown): JsonRecord {
  return isRecord(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
