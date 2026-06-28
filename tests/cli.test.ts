import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);

test("CLI imports a payload and writes a route decision", async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "metis-policy-cli-"));
  try {
    const profilePath = path.join(tempDir, "profile.json");
    const decisionPath = path.join(tempDir, "decision.json");
    const payloadPath = path.join(process.cwd(), "examples", "metis-qwen3-8b-leaderboard-payload.json");

    await execFileAsync(process.execPath, [
      "dist/src/cli.js",
      "import",
      payloadPath,
      "--out",
      profilePath
    ]);
    const { stdout } = await execFileAsync(process.execPath, [
      "dist/src/cli.js",
      "decide",
      "--profile",
      profilePath,
      "--prompt",
      "Summarise these notes into five bullets.",
      "--out",
      decisionPath
    ]);
    const decision = JSON.parse(await readFile(decisionPath, "utf8"));

    assert.match(stdout, /Route: local \/ ollama \/ qwen3:8b/);
    assert.equal(decision.selected_route.kind, "local");
    assert.equal(JSON.stringify(decision).includes("Summarise these notes"), false);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
