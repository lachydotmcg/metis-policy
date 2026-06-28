import { createHash } from "node:crypto";
import { classifyPrompt } from "../classify/classifier.js";
import {
  defaultUserPreferences,
  type EvidenceCitation,
  type ModelCapability,
  type PolicyProfile,
  type ProviderAccount,
  type ProviderModel,
  type Route,
  type RouteDecision,
  type RouteScore,
  type RouterPreset,
  type TaskQuality,
  type TaskType,
  type UserPreferences
} from "../schema/contracts.js";
import { POLICY_VERSION, RULESET_VERSION, SCHEMA_VERSION } from "../schema/version.js";

interface Candidate {
  route: Route;
  quality: number;
  speed: number;
  cost: number;
  privacy: number;
  availability: number;
  preferenceBonus: number;
  riskPenalty: number;
  evidence: EvidenceCitation[];
  warnings: string[];
}

const WEIGHTS: Record<RouterPreset, Omit<RouteScore["components"], "risk_penalty" | "preference_bonus">> = {
  balanced: { quality: 0.42, speed: 0.18, cost: 0.16, privacy: 0.14, availability: 0.1 },
  local_first: { quality: 0.34, speed: 0.14, cost: 0.18, privacy: 0.22, availability: 0.12 },
  best_quality: { quality: 0.66, speed: 0.1, cost: 0.04, privacy: 0.08, availability: 0.12 },
  cheapest: { quality: 0.3, speed: 0.1, cost: 0.38, privacy: 0.1, availability: 0.12 },
  private: { quality: 0.28, speed: 0.08, cost: 0.1, privacy: 0.44, availability: 0.1 }
};

export interface DecideOptions {
  createdAt?: string;
  overridePreferences?: Partial<UserPreferences>;
}

export function decideRoute(
  profile: PolicyProfile,
  prompt: string,
  options: DecideOptions = {}
): RouteDecision {
  const prefs = mergePreferences(profile.user_preferences, options.overridePreferences);
  const classification = classifyPrompt(prompt);
  const createdAt = options.createdAt ?? new Date().toISOString();
  const promptHash = createHash("sha256").update(prompt, "utf8").digest("hex");
  const preferenceEvidence = preferenceCitation(prefs);
  const classificationEvidence = classificationCitation(classification.task_type, classification.confidence);

  if (prefs.manual_route) {
    const manualScore = manualRouteScore(prefs.manual_route, preferenceEvidence);
    return {
      schema_version: SCHEMA_VERSION,
      policy_version: POLICY_VERSION,
      created_at: createdAt,
      task_type: classification.task_type,
      prompt_profile: {
        estimated_tokens: classification.estimated_tokens,
        signals: classification.signals,
        raw_prompt_stored: false,
        prompt_sha256: promptHash
      },
      router_preset: prefs.preset,
      selected_route: prefs.manual_route,
      confidence: 0.72,
      fallback_routes: [],
      reason: `Manual model selection is set in the policy profile, so the router returns ${routeLabel(prefs.manual_route)} without scoring alternatives.`,
      evidence: [classificationEvidence, preferenceEvidence],
      scores: [manualScore],
      warnings: ["Manual override bypasses automatic route scoring."],
      reproducibility: {
        ruleset_version: RULESET_VERSION,
        deterministic: true,
        profile_id: profile.profile_id
      }
    };
  }

  const candidates = buildCandidates(profile, prefs, classification.task_type, classification.estimated_tokens);
  const scored = candidates
    .map((candidate) => scoreCandidate(candidate, prefs.preset))
    .sort((a, b) => b.total - a.total || routeLabel(a.route).localeCompare(routeLabel(b.route)));

  if (scored.length === 0) {
    const selected: Route = { kind: "none", availability: "unavailable" };
    return {
      schema_version: SCHEMA_VERSION,
      policy_version: POLICY_VERSION,
      created_at: createdAt,
      task_type: classification.task_type,
      prompt_profile: {
        estimated_tokens: classification.estimated_tokens,
        signals: classification.signals,
        raw_prompt_stored: false,
        prompt_sha256: promptHash
      },
      router_preset: prefs.preset,
      selected_route: selected,
      confidence: 0.1,
      fallback_routes: fallbackFromUnconfiguredProviders(profile),
      reason: "No available route matched the current profile constraints.",
      evidence: [classificationEvidence, preferenceEvidence],
      scores: [],
      warnings: ["No local model or connected provider was available for this policy profile."],
      reproducibility: {
        ruleset_version: RULESET_VERSION,
        deterministic: true,
        profile_id: profile.profile_id
      }
    };
  }

  const selected = scored[0];
  const fallbackRoutes = scored.slice(1, 3).map((score) => score.route);
  if (fallbackRoutes.length === 0) {
    fallbackRoutes.push(...fallbackFromUnconfiguredProviders(profile).slice(0, 1));
  }
  const warnings = Array.from(
    new Set([...selected.warnings, ...scored.flatMap((score) => score.warnings)])
  );

  return {
    schema_version: SCHEMA_VERSION,
    policy_version: POLICY_VERSION,
    created_at: createdAt,
    task_type: classification.task_type,
    prompt_profile: {
      estimated_tokens: classification.estimated_tokens,
      signals: classification.signals,
      raw_prompt_stored: false,
      prompt_sha256: promptHash
    },
    router_preset: prefs.preset,
    selected_route: selected.route,
    confidence: confidence(selected, scored[1]),
    fallback_routes: fallbackRoutes,
    reason: buildReason(selected, classification.task_type, prefs.preset),
    evidence: dedupeEvidence([classificationEvidence, preferenceEvidence, ...selected.evidence]),
    scores: scored,
    warnings,
    reproducibility: {
      ruleset_version: RULESET_VERSION,
      deterministic: true,
      profile_id: profile.profile_id
    }
  };
}

function buildCandidates(
  profile: PolicyProfile,
  prefs: UserPreferences,
  taskType: TaskType,
  estimatedTokens: number
): Candidate[] {
  const candidates: Candidate[] = [];
  const privacyForced =
    taskType === "private_sensitive" || prefs.privacy_mode === "strict" || prefs.preset === "private";

  if (!prefs.cloud_only) {
    for (const model of profile.models.filter((item) => item.available)) {
      candidates.push(localCandidate(model, prefs, taskType, estimatedTokens, privacyForced));
    }
  }

  if (!prefs.local_only && !privacyForced) {
    for (const provider of profile.provider_accounts) {
      candidates.push(...cloudCandidates(provider, prefs, taskType, estimatedTokens));
    }
  }

  return candidates;
}

function localCandidate(
  model: ModelCapability,
  prefs: UserPreferences,
  taskType: TaskType,
  estimatedTokens: number,
  privacyForced: boolean
): Candidate {
  const qualityEvidence = qualityFor(model, taskType);
  const warnings: string[] = [];
  let riskPenalty = 0;
  let quality = qualityEvidence.score;
  const threshold = prefs.acceptance_thresholds?.[taskType] ?? 0.72;

  if (qualityEvidence.status === "missing") {
    quality = 0.34;
    warnings.push(`No direct ${taskType} benchmark evidence for ${model.id}.`);
    riskPenalty += 0.08;
  } else if (qualityEvidence.status === "inferred") {
    warnings.push(`${taskType} quality for ${model.id} uses proxy evidence from ${qualityEvidence.source_category}.`);
    riskPenalty += 0.04;
  }

  if (quality < threshold && !privacyForced) {
    riskPenalty += Math.min(0.18, threshold - quality);
  }

  if (taskType === "long_context") {
    if (!model.context_window_tokens) {
      riskPenalty += 0.18;
      warnings.push(`${model.id} has no measured context window in the imported profile.`);
    } else if (estimatedTokens > model.context_window_tokens * 0.65) {
      riskPenalty += 0.28;
      warnings.push(`${model.id} may exceed its measured context window for this prompt.`);
    } else if (model.context_window_tokens < 8192) {
      riskPenalty += 0.12;
      warnings.push(`${model.id} was benchmarked with a small context window for a long-context task.`);
    }
    if (model.risks.context_spill === "detected") {
      riskPenalty += 0.25;
      warnings.push(`Selected local model ${model.id} has detected context-spill risk.`);
    } else if (model.risks.context_spill === "unknown") {
      riskPenalty += 0.16;
      warnings.push(`${model.id} has unknown long-context spill behavior in this profile.`);
    }
  }

  if (taskType === "frontend_design" && model.risks.frontend_visual_judgement !== "measured") {
    riskPenalty += 0.2;
    warnings.push(
      `Frontend-design routing for ${model.id} needs judge or human visual validation before it becomes the default.`
    );
  }

  if (model.risks.saturated_benchmark) {
    warnings.push("Saturated benchmark result is treated as bounded suite evidence, not a general intelligence ratio.");
  }

  return {
    route: {
      kind: "local",
      model: model.id,
      runtime: model.runtime,
      availability: "available"
    },
    quality: clamp01(quality),
    speed: speedScore(model.performance.mean_decode_tps),
    cost: 0.86,
    privacy: 1,
    availability: 1,
    preferenceBonus: localPreferenceBonus(prefs.preset),
    riskPenalty,
    evidence: dedupeEvidence([
      ...evidenceForMetric(model, qualityEvidence.evidence_id),
      ...evidenceForMetric(model, "mean_decode_tps"),
      ...evidenceForMetric(model, "mean_energy_j"),
      ...evidenceForMetric(model, "context_window_tokens"),
      ...evidenceForMetric(model, "saturated_benchmark")
    ]),
    warnings
  };
}

function cloudCandidates(
  provider: ProviderAccount,
  prefs: UserPreferences,
  taskType: TaskType,
  estimatedTokens: number
): Candidate[] {
  if (provider.status === "not_configured") {
    return [];
  }
  return provider.models
    .filter((model) => model.available)
    .map((model) => cloudCandidate(provider, model, prefs, taskType, estimatedTokens));
}

function cloudCandidate(
  provider: ProviderAccount,
  model: ProviderModel,
  prefs: UserPreferences,
  taskType: TaskType,
  estimatedTokens: number
): Candidate {
  const warnings: string[] = [];
  let riskPenalty = 0;
  if (provider.status === "rate_limited") {
    riskPenalty += 0.22;
    warnings.push(`${provider.provider} is marked rate_limited; local backup should be preferred when viable.`);
  }
  if (provider.status === "quota_exhausted") {
    riskPenalty += 0.45;
    warnings.push(`${provider.provider} is marked quota_exhausted; this route should be fallback only.`);
  }
  if (taskType === "long_context" && model.context_window_tokens && estimatedTokens > model.context_window_tokens * 0.8) {
    riskPenalty += 0.18;
    warnings.push(`${model.id} may be close to its configured context window.`);
  }

  return {
    route: {
      kind: "cloud",
      provider: provider.provider,
      model: model.id,
      availability: provider.status === "connected" ? "available" : provider.status
    },
    quality: cloudQuality(model, taskType),
    speed: 0.65,
    cost: cloudCostScore(model.quality_tier),
    privacy: 0.32,
    availability: provider.status === "connected" ? 1 : 0.35,
    preferenceBonus: cloudPreferenceBonus(prefs.preset, model.quality_tier),
    riskPenalty,
    evidence: [
      ...provider.evidence,
      {
        id: `provider:${provider.provider}:${model.id}:quality-tier`,
        source_type: "provider_account",
        source: `${provider.provider} account config`,
        model_id: model.id,
        metric: "quality_tier",
        value: model.quality_tier,
        summary: `${model.id} is configured as a ${model.quality_tier} cloud model.`
      }
    ],
    warnings
  };
}

function scoreCandidate(candidate: Candidate, preset: RouterPreset): RouteScore {
  const weights = WEIGHTS[preset];
  const total =
    candidate.quality * weights.quality +
    candidate.speed * weights.speed +
    candidate.cost * weights.cost +
    candidate.privacy * weights.privacy +
    candidate.availability * weights.availability +
    candidate.preferenceBonus -
    candidate.riskPenalty;
  return {
    route: candidate.route,
    total: clamp01(total),
    components: {
      quality: round(candidate.quality),
      speed: round(candidate.speed),
      cost: round(candidate.cost),
      privacy: round(candidate.privacy),
      availability: round(candidate.availability),
      risk_penalty: round(candidate.riskPenalty),
      preference_bonus: round(candidate.preferenceBonus)
    },
    evidence: candidate.evidence,
    warnings: candidate.warnings
  };
}

function qualityFor(model: ModelCapability, taskType: TaskType): TaskQuality & { score: number } {
  const found = model.quality.by_task_type[taskType];
  if (found?.score !== undefined) {
    return { ...found, score: found.score };
  }
  if (model.quality.mean !== undefined) {
    return {
      score: Math.max(0, model.quality.mean - 0.08),
      status: "inferred",
      source_category: "mean_quality",
      caveat: `Using model mean quality as a weak proxy for ${taskType}.`,
      evidence_id: "mean_quality"
    };
  }
  return {
    score: 0.34,
    status: "missing",
    caveat: `No quality evidence for ${taskType}.`
  };
}

function evidenceForMetric(model: ModelCapability, metricOrId: string | undefined): EvidenceCitation[] {
  if (!metricOrId) {
    return [];
  }
  return model.evidence.filter((item) => item.id === metricOrId || item.metric === metricOrId);
}

function cloudQuality(model: ProviderModel, taskType: TaskType): number {
  const base = {
    frontier: 0.96,
    standard: 0.82,
    cheap: 0.68,
    unknown: 0.72
  }[model.quality_tier];
  if (taskType === "frontend_design" && model.quality_tier === "frontier") {
    return 0.98;
  }
  if (taskType === "long_context" && model.context_window_tokens && model.context_window_tokens >= 100000) {
    return Math.min(0.98, base + 0.04);
  }
  return base;
}

function cloudCostScore(tier: ProviderModel["quality_tier"]): number {
  return {
    frontier: 0.28,
    standard: 0.48,
    cheap: 0.72,
    unknown: 0.46
  }[tier];
}

function speedScore(decodeTps: number | undefined): number {
  if (decodeTps === undefined) {
    return 0.45;
  }
  return clamp01(decodeTps / 50);
}

function localPreferenceBonus(preset: RouterPreset): number {
  return {
    balanced: 0,
    local_first: 0.12,
    best_quality: 0,
    cheapest: 0.1,
    private: 0.16
  }[preset];
}

function cloudPreferenceBonus(preset: RouterPreset, tier: ProviderModel["quality_tier"]): number {
  if (preset === "best_quality" && tier === "frontier") {
    return 0.12;
  }
  if (preset === "balanced") {
    return 0;
  }
  if (preset === "cheapest" && tier === "cheap") {
    return 0.08;
  }
  return 0;
}

function confidence(selected: RouteScore, fallback: RouteScore | undefined): number {
  const gap = fallback ? Math.max(0, selected.total - fallback.total) : 0.18;
  return clamp01(round(0.38 + selected.total * 0.48 + gap * 0.28));
}

function buildReason(selected: RouteScore, taskType: TaskType, preset: RouterPreset): string {
  const route = routeLabel(selected.route);
  const component = selected.components;
  const strengths: string[] = [];
  if (component.quality >= 0.8) strengths.push("strong quality evidence");
  if (component.speed >= 0.6) strengths.push("acceptable measured speed");
  if (component.cost >= 0.75) strengths.push("low configured cost pressure");
  if (component.privacy >= 0.9) strengths.push("local privacy");
  if (component.preference_bonus > 0) strengths.push(`${preset.replace("_", "-")} preference fit`);
  if (strengths.length === 0) strengths.push("best available score under the current constraints");
  return `${route} is selected for ${taskType} because it has ${strengths.join(", ")}. The decision is deterministic and based on the profile evidence plus the ${preset.replace("_", "-")} preset.`;
}

function fallbackFromUnconfiguredProviders(profile: PolicyProfile): Route[] {
  const routes: Route[] = [];
  for (const provider of profile.provider_accounts) {
    if (provider.status !== "not_configured") {
      continue;
    }
    const model = provider.models.find((item) => item.available);
    if (model) {
      routes.push({
        kind: "cloud",
        provider: provider.provider,
        model: model.id,
        availability: "not_configured",
        condition: "Configure this provider before use."
      });
    }
  }
  return routes;
}

function manualRouteScore(route: Route, evidence: EvidenceCitation): RouteScore {
  return {
    route,
    total: 0.72,
    components: {
      quality: 0.72,
      speed: 0.5,
      cost: 0.5,
      privacy: route.kind === "local" ? 1 : 0.3,
      availability: 0.7,
      risk_penalty: 0,
      preference_bonus: 0.2
    },
    evidence: [evidence],
    warnings: ["Manual override bypasses automatic route scoring."]
  };
}

function mergePreferences(
  profilePrefs: UserPreferences,
  override: Partial<UserPreferences> | undefined
): UserPreferences {
  const defaults = defaultUserPreferences();
  const cleanedOverride = Object.fromEntries(
    Object.entries(override ?? {}).filter(([, value]) => value !== undefined)
  ) as Partial<UserPreferences>;
  return {
    ...defaults,
    ...profilePrefs,
    ...cleanedOverride,
    schema_version: SCHEMA_VERSION,
    acceptance_thresholds: {
      ...defaults.acceptance_thresholds,
      ...profilePrefs.acceptance_thresholds,
      ...cleanedOverride.acceptance_thresholds
    }
  };
}

function preferenceCitation(prefs: UserPreferences): EvidenceCitation {
  return {
    id: `preference:${prefs.preset}`,
    source_type: "user_preference",
    source: "PolicyProfile.user_preferences",
    metric: "router_preset",
    value: prefs.preset,
    summary: `Router preset is ${prefs.preset.replace("_", "-")}.`
  };
}

function classificationCitation(taskType: TaskType, confidenceValue: number): EvidenceCitation {
  return {
    id: `classification:${taskType}`,
    source_type: "policy_rule",
    source: RULESET_VERSION,
    metric: "task_type",
    value: taskType,
    summary: `Prompt classified as ${taskType} with confidence ${confidenceValue.toFixed(2)}.`
  };
}

function routeLabel(route: Route): string {
  if (route.kind === "none") {
    return "no available route";
  }
  const parts: string[] = [route.kind];
  if (route.provider) parts.push(route.provider);
  if (route.runtime) parts.push(route.runtime);
  if (route.model) parts.push(route.model);
  return parts.join(" / ");
}

function dedupeEvidence(evidence: EvidenceCitation[]): EvidenceCitation[] {
  const seen = new Set<string>();
  const out: EvidenceCitation[] = [];
  for (const item of evidence) {
    if (seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
