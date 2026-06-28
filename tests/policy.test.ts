import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { importBenchmarkArtifact } from "../src/artifacts/importer.js";
import { decideRoute } from "../src/policy/scorer.js";
import type { PolicyProfile } from "../src/schema/contracts.js";

const examplePayload = path.join(process.cwd(), "examples", "metis-qwen3-8b-leaderboard-payload.json");

async function importedProfile(): Promise<PolicyProfile> {
  return importBenchmarkArtifact(examplePayload, {
    createdAt: "2026-06-28T00:00:00.000Z",
    profileId: "policy-test-profile"
  });
}

function withConnectedCloud(profile: PolicyProfile): PolicyProfile {
  const next = structuredClone(profile);
  next.provider_accounts = [
    {
      schema_version: next.schema_version,
      provider: "anthropic",
      status: "connected",
      default_model: "claude-sonnet-4-6",
      models: [
        {
          id: "claude-sonnet-4-6",
          display_name: "Claude Sonnet 4.6",
          quality_tier: "frontier",
          context_window_tokens: 200000,
          available: true
        }
      ],
      evidence: [
        {
          id: "provider:anthropic:test",
          source_type: "provider_account",
          source: "test profile",
          summary: "Anthropic account is connected for test routing."
        }
      ]
    }
  ];
  return next;
}

test("measured summarisation evidence can select local first", async () => {
  const profile = await importedProfile();
  const decision = decideRoute(profile, "Summarise these notes into five bullets.", {
    createdAt: "2026-06-28T00:00:00.000Z"
  });

  assert.equal(decision.selected_route.kind, "local");
  assert.equal(decision.selected_route.model, "qwen3:8b");
  assert.ok(decision.evidence.some((item) => item.metric === "category_mean.summarisation"));
  assert.equal(decision.prompt_profile.raw_prompt_stored, false);
  assert.equal(decision.reason.includes("qwen3:8b"), true);
});

test("connected cloud can handle a profile with no benchmark evidence", async () => {
  const profile = withConnectedCloud(await importedProfile());
  profile.models = [];
  const decision = decideRoute(profile, "Answer a general question.", {
    createdAt: "2026-06-28T00:00:00.000Z"
  });

  assert.equal(decision.selected_route.kind, "cloud");
  assert.equal(decision.selected_route.provider, "anthropic");
});

test("local-only mode blocks cloud candidates", async () => {
  const profile = withConnectedCloud(await importedProfile());
  const decision = decideRoute(profile, "Analyse this long document and compare the full transcript.", {
    createdAt: "2026-06-28T00:00:00.000Z",
    overridePreferences: { local_only: true }
  });

  assert.equal(decision.selected_route.kind, "local");
  assert.equal(decision.scores.every((score) => score.route.kind !== "cloud"), true);
});

test("cloud-only mode blocks local candidates", async () => {
  const profile = withConnectedCloud(await importedProfile());
  const decision = decideRoute(profile, "Summarise these notes into five bullets.", {
    createdAt: "2026-06-28T00:00:00.000Z",
    overridePreferences: { cloud_only: true }
  });

  assert.equal(decision.selected_route.kind, "cloud");
  assert.equal(decision.scores.every((score) => score.route.kind !== "local"), true);
});

test("privacy-sensitive prompts force local when a local route exists", async () => {
  const profile = withConnectedCloud(await importedProfile());
  const decision = decideRoute(profile, "Summarise this confidential note with an API key and patient details.", {
    createdAt: "2026-06-28T00:00:00.000Z"
  });

  assert.equal(decision.task_type, "private_sensitive");
  assert.equal(decision.selected_route.kind, "local");
  assert.equal(decision.scores.some((score) => score.route.kind === "cloud"), false);
});

test("long-context prompts avoid local routes with unknown spill behavior", async () => {
  const profile = withConnectedCloud(await importedProfile());
  const decision = decideRoute(profile, "Analyse this long document and compare facts across the whole transcript.", {
    createdAt: "2026-06-28T00:00:00.000Z"
  });

  assert.equal(decision.task_type, "long_context");
  assert.equal(decision.selected_route.kind, "cloud");
  assert.ok(decision.warnings.some((warning) => warning.includes("unknown long-context spill")));
});

test("long-context prompts avoid local routes with detected spill behavior", async () => {
  const profile = withConnectedCloud(await importedProfile());
  profile.models[0].risks.context_spill = "detected";
  const decision = decideRoute(profile, "Analyse this long document and compare facts across the whole transcript.", {
    createdAt: "2026-06-28T00:00:00.000Z"
  });

  assert.equal(decision.selected_route.kind, "cloud");
  assert.ok(decision.warnings.some((warning) => warning.includes("detected context-spill")));
});

test("frontend-design routing prefers frontier cloud and carries the visual judgement caveat", async () => {
  const profile = withConnectedCloud(await importedProfile());
  const decision = decideRoute(profile, "Design a polished responsive frontend dashboard in React.", {
    createdAt: "2026-06-28T00:00:00.000Z"
  });

  assert.equal(decision.task_type, "frontend_design");
  assert.equal(decision.selected_route.kind, "cloud");
  assert.ok(decision.warnings.some((warning) => warning.includes("visual validation")));
});

test("manual model selection bypasses automatic scoring", async () => {
  const profile = await importedProfile();
  profile.user_preferences.manual_route = {
    kind: "local",
    model: "qwen3:8b",
    runtime: "ollama",
    availability: "available"
  };
  const decision = decideRoute(profile, "Summarise these notes.", {
    createdAt: "2026-06-28T00:00:00.000Z"
  });

  assert.equal(decision.selected_route.kind, "local");
  assert.equal(decision.warnings.includes("Manual override bypasses automatic route scoring."), true);
});
