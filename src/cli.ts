#!/usr/bin/env node
import { importBenchmarkArtifact } from "./artifacts/importer.js";
import { renderDecision } from "./explain/render.js";
import { readJsonFile, writeJsonFile } from "./io/json.js";
import { decideRoute } from "./policy/scorer.js";
import type { PolicyProfile, RouteDecision, RouterPreset, UserPreferences } from "./schema/contracts.js";

const PRESETS = new Set<RouterPreset>([
  "balanced",
  "local_first",
  "best_quality",
  "cheapest",
  "private"
]);

async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "import") {
    await runImport(rest);
    return;
  }
  if (command === "decide") {
    await runDecide(rest);
    return;
  }
  if (command === "explain") {
    await runExplain(rest);
    return;
  }

  throw new CliError(`Unknown command: ${command}`);
}

async function runImport(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const input = parsed.positionals[0];
  if (!input) {
    throw new CliError("import requires a leaderboard payload file or benchmark artifact directory.");
  }
  const out = stringOpt(parsed, "out") ?? "profile.json";
  const includeProviderTemplate = !parsed.flags.has("no-provider-template");
  const profile = await importBenchmarkArtifact(input, { includeProviderTemplate });
  applyConnectedProviderOption(profile, parsed);
  await writeJsonFile(out, profile);
  console.log(`Imported ${profile.models.length} model(s) from ${profile.source.run_id ?? "benchmark payload"}.`);
  console.log(`Wrote ${out}.`);
  console.log("Provider accounts are profile state; edit provider status to connected when the user has access.");
}

async function runDecide(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const profilePath = stringOpt(parsed, "profile");
  const prompt = stringOpt(parsed, "prompt");
  if (!profilePath) {
    throw new CliError("decide requires --profile <profile.json>.");
  }
  if (!prompt) {
    throw new CliError("decide requires --prompt \"...\".");
  }
  const profile = await readJsonFile<PolicyProfile>(profilePath);
  const overridePreferences = preferenceOverrides(parsed);
  const decision = decideRoute(profile, prompt, { overridePreferences });
  const out = stringOpt(parsed, "out");
  if (out) {
    await writeJsonFile(out, decision);
  }
  if (parsed.flags.has("json")) {
    console.log(JSON.stringify(decision, null, 2));
  } else {
    console.log(renderDecision(decision));
    if (out) {
      console.log(`Decision written to ${out}.`);
    }
  }
}

async function runExplain(args: string[]): Promise<void> {
  const parsed = parseArgs(args);
  const decisionPath = stringOpt(parsed, "decision");
  if (!decisionPath) {
    throw new CliError("explain requires --decision <decision.json>.");
  }
  const decision = await readJsonFile<RouteDecision>(decisionPath);
  console.log(renderDecision(decision));
}

function preferenceOverrides(parsed: ParsedArgs): Partial<UserPreferences> {
  const preset = stringOpt(parsed, "preset");
  if (preset && !PRESETS.has(preset as RouterPreset)) {
    throw new CliError(`Unknown preset: ${preset}`);
  }
  return {
    preset: preset as RouterPreset | undefined,
    local_only: parsed.flags.has("local-only") ? true : undefined,
    cloud_only: parsed.flags.has("cloud-only") ? true : undefined,
    privacy_mode: parsed.flags.has("strict-privacy") ? "strict" : undefined
  };
}

function applyConnectedProviderOption(profile: PolicyProfile, parsed: ParsedArgs): void {
  const providerSpec = stringOpt(parsed, "connect-provider");
  if (!providerSpec) {
    return;
  }
  const [provider, model, tier, contextWindow] = providerSpec.split(":");
  if (!provider || !model) {
    throw new CliError("--connect-provider expects provider:model[:tier][:context_tokens].");
  }
  const existing = profile.provider_accounts.find((item) => item.provider === provider);
  const providerModel = {
    id: model,
    display_name: model,
    quality_tier: (tier as "frontier" | "standard" | "cheap" | "unknown" | undefined) ?? "unknown",
    context_window_tokens: contextWindow ? Number(contextWindow) : undefined,
    available: true
  };
  if (existing) {
    existing.status = "connected";
    existing.default_model = model;
    existing.models = [providerModel];
    existing.evidence.push({
      id: `provider:${provider}:cli-connected`,
      source_type: "provider_account",
      source: "metis-policy import --connect-provider",
      summary: `${provider} was marked connected from CLI import options.`
    });
    return;
  }
  profile.provider_accounts.push({
    schema_version: profile.schema_version,
    provider,
    status: "connected",
    default_model: model,
    models: [providerModel],
    evidence: [
      {
        id: `provider:${provider}:cli-connected`,
        source_type: "provider_account",
        source: "metis-policy import --connect-provider",
        summary: `${provider} was marked connected from CLI import options.`
      }
    ]
  });
}

interface ParsedArgs {
  positionals: string[];
  flags: Set<string>;
  options: Map<string, string>;
}

function parseArgs(args: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Set<string>();
  const options = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    const next = args[index + 1];
    if (!next || next.startsWith("--")) {
      flags.add(name);
      continue;
    }
    options.set(name, next);
    index += 1;
  }
  return { positionals, flags, options };
}

function stringOpt(parsed: ParsedArgs, name: string): string | undefined {
  return parsed.options.get(name);
}

function printHelp(): void {
  console.log(`metis-policy

Commands:
  metis-policy import <leaderboard_payload.json|artifact-dir> --out profile.json
  metis-policy decide --profile profile.json --prompt "Summarise this document" [--out decision.json]
  metis-policy explain --decision decision.json

Options:
  --preset <balanced|local_first|best_quality|cheapest|private>
  --local-only
  --cloud-only
  --strict-privacy
  --connect-provider provider:model[:tier][:context_tokens]
  --json
`);
}

class CliError extends Error {}

main(process.argv.slice(2)).catch((error: unknown) => {
  if (error instanceof CliError) {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  console.error(error);
  process.exitCode = 1;
});
