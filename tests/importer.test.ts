import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { importBenchmarkArtifact } from "../src/artifacts/importer.js";

const examplePayload = path.join(process.cwd(), "examples", "metis-qwen3-8b-leaderboard-payload.json");

test("imports a Metis leaderboard payload into a policy profile", async () => {
  const profile = await importBenchmarkArtifact(examplePayload, {
    createdAt: "2026-06-28T00:00:00.000Z",
    profileId: "test-profile"
  });

  assert.equal(profile.schema_version, "0.1.0");
  assert.equal(profile.profile_id, "test-profile");
  assert.equal(profile.source.run_id, "example-qwen3-8b");
  assert.equal(profile.models.length, 1);
  assert.equal(profile.models[0].id, "qwen3:8b");
  assert.equal(profile.models[0].kind, "local");
  assert.equal(profile.models[0].runtime, "ollama");
  assert.equal(profile.models[0].quality.by_task_type.summarisation?.score, 0.93);
  assert.equal(profile.models[0].quality.by_task_type.frontend_design?.status, "inferred");
  assert.equal(profile.provider_accounts[0].status, "not_configured");
  assert.ok(profile.notes.some((note) => note.includes("Raw model outputs are not uploaded")));
});

test("imported profile does not contain raw records or model outputs", async () => {
  const profile = await importBenchmarkArtifact(examplePayload, {
    createdAt: "2026-06-28T00:00:00.000Z",
    profileId: "privacy-profile"
  });
  const serialized = JSON.stringify(profile);

  assert.equal(serialized.includes("records_jsonl_included"), false);
  assert.equal(serialized.includes("raw output"), false);
  assert.ok(profile.models[0].evidence.some((item) => item.metric === "raw_outputs_excluded"));
});
