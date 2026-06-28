# Metis Policy Handoff

## Implementation Status

The first deterministic CLI contract now exists.

Implemented:

- TypeScript package and CLI.
- Versioned JSON schemas for `PolicyProfile`, `ModelCapability`,
  `UserPreferences`, `RouteDecision`, and `ProviderAccount`.
- `leaderboard_payload.json` importer that does not require raw `records.jsonl`.
- Deterministic prompt classifier for the first six task families.
- Route scorer for local models, connected cloud providers, router presets,
  manual override, privacy-sensitive prompts, long-context risk, and
  frontend-design visual-judgement caveats.
- Explanation renderer with cited benchmark/config evidence.
- Example qwen3:8b payload and end-to-end demo.
- Tests covering importer, classifier, CLI, measured local routing, missing
  benchmark evidence, local-only, cloud-only, privacy-sensitive, long-context
  unknown/detected spill behavior, frontend-design caveat, and manual override.

Current verification command:

```powershell
npm.cmd test
npm.cmd run demo
```

Read `docs/READY_FOR_ORCHESTRATION.md` before starting the future
`metis-orchestration` repo.

## Current Intent

Build `metis-policy` as a separate public repo between Metis Benchmark and Metis
Orchestration.

Metis Benchmark already produces evidence: model quality, hardware behavior,
cost, speed, VRAM, energy, step-depth failures, context spill, and artifact
generation checks. Metis Policy should consume that evidence and produce
explainable routing decisions for the future desktop app.

The user wants three distinct projects:

1. `metis` - Benchmark. Measures.
2. `metis-policy` - Policy. Decides.
3. `metis-orchestration` - App/runtime. Executes.

Do not fold Policy into Benchmark. Do not begin the Orchestration app before
Policy has a usable route-decision contract.

## Product Direction

Public product from day one.

The product framing is **optimal routing**:

- cost saving when local is good enough
- quota/rate-limit backup when cloud access is constrained
- privacy/local-first when prompts are sensitive
- genuine first-choice local capability when benchmark evidence supports it
- cloud/frontier routing when the task needs stronger capability

Avoid simplistic "local vs cloud" marketing. The user wants the best route for
the task, hardware, provider access, and user preference.

## Expected Relationship To Orchestration

The future Electron app should have:

- a chat interface
- a model/router selector near the send button, similar to modern AI apps
- router presets such as Balanced, Local-first, Best quality, Cheapest, Private
- manual model selection for users who want control
- a top-left button opening a skill-tree/policy-graph view
- editable branches, e.g. replace Opus with Sonnet for frontend design
- automated prompt/context injections based on detected task type
- later reference-library support: user images, design references, Pinterest-like
  boards, local notes, and graph retrieval
- eventual mobile support, likely web companion first

Policy's job is to provide the data model and decision contract that makes this
app explainable rather than vibes-based.

## Recommended First Architecture

Start as a small TypeScript package plus CLI because the future app is likely
Electron/TypeScript.

Suggested folders:

```text
src/
  artifacts/       import Metis Benchmark outputs
  classify/        prompt-to-task-family rules
  policy/          route scoring and fallback selection
  schema/          versioned JSON contracts
  explain/         human-readable decision summaries
tests/
examples/
docs/
```

Keep the first version deterministic and dependency-light. Add ML classifiers
later only after rule-based routing is testable and explainable.

## First Build Batch

1. Define JSON schemas:
   - `PolicyProfile`
   - `ModelCapability`
   - `UserPreferences`
   - `RouteDecision`
   - `ProviderAccount`
2. Add an importer for Metis Benchmark artifacts:
   - preferred: `leaderboard_payload.json`
   - optionally: `manifest.json`, `scores.jsonl`, `report.md`
   - never require raw `records.jsonl`
3. Build a deterministic classifier:
   - summarisation
   - coding
   - frontend_design
   - long_context
   - private_sensitive
   - general_chat
4. Build a route scorer:
   - quality evidence
   - latency/speed evidence
   - cost preference
   - privacy preference
   - local availability
   - provider availability
   - fallback behavior
5. Add a CLI:
   - `metis-policy import <benchmark-artifact-dir>`
   - `metis-policy decide --profile <profile.json> --prompt "..."`
   - `metis-policy explain --decision <decision.json>`
6. Add tests with fixtures:
   - measured local profile
   - no benchmark evidence
   - local-only mode
   - cloud-only mode
   - privacy-sensitive prompt
   - long-context prompt
   - frontend-design prompt requiring judge/human caveat

## First Public Demo

The first credible demo should not be an Electron app. It should be a terminal
or script demo:

```powershell
metis-policy import examples/metis-qwen3-8b-leaderboard-payload.json --out profile.json
metis-policy decide --profile profile.json --prompt "Summarise this document..."
```

Expected output:

- selected route
- confidence
- fallback route
- plain-English reason
- cited evidence from imported Metis artifacts

Once this feels solid, start Metis Orchestration.

## Important Constraints

- Version every schema.
- Keep decisions reproducible.
- Do not hardcode live provider prices.
- Do not upload raw prompts or model outputs by default.
- Treat saturated benchmark results as bounded suite evidence, not general model
  intelligence.
- Prefer explainable policy rules first. Hidden heuristics are bad product here.
- Local models are not "second class"; route local when evidence says local is
  optimal.

## Ready Point

The clear handover point is:

> Metis Policy is ready for Orchestration when the CLI can import a real Metis
> Benchmark payload, classify a prompt, choose a route, explain the route using
> cited benchmark evidence, and pass the readiness checklist in
> `docs/READY_FOR_ORCHESTRATION.md`.

Do not begin the real Electron app before that is true.
