# Metis Policy

Evidence-backed routing policy for Metis.

Metis has three separate layers:

1. **Metis Benchmark** - measures model quality, hardware behavior, speed, cost,
   and failure modes on real machines.
2. **Metis Policy** - turns those benchmark artifacts into explainable routing
   decisions.
3. **Metis Orchestration** - the future desktop/mobile app that executes those
   decisions in a chat and agent interface.

This repo is layer 2. It does not run models, collect benchmarks, manage billing,
or render the final app. Its job is to answer:

> Given this user's hardware, installed local models, connected cloud providers,
> budget/privacy/preferences, and measured Metis evidence, which route should
> handle this task?

## Current Contract

The first usable contract is a dependency-light TypeScript package plus CLI.

It can:

- import a Metis Benchmark `leaderboard_payload.json`
- produce a versioned `PolicyProfile`
- classify prompts as `summarisation`, `coding`, `frontend_design`,
  `long_context`, `private_sensitive`, or `general_chat`
- score local and connected cloud routes with deterministic rules
- respect router presets: `balanced`, `local_first`, `best_quality`,
  `cheapest`, and `private`
- support local-only, cloud-only, strict-privacy, and manual-override modes
- return a versioned `RouteDecision` with confidence, fallback, reason,
  evidence citations, warnings, and score components

The policy stores prompt metadata and a SHA-256 hash in decisions, not the raw
prompt text.

## Quick Start

```powershell
npm.cmd install
npm.cmd test
npm.cmd run demo
```

Run the CLI directly after building:

```powershell
npm.cmd run build
node dist/src/cli.js import examples/metis-qwen3-8b-leaderboard-payload.json --out profile.json --connect-provider anthropic:claude-sonnet-4-6:frontier:200000
node dist/src/cli.js decide --profile profile.json --prompt "Summarise these notes into five bullets." --out decision.json
node dist/src/cli.js explain --decision decision.json
```

`--connect-provider` is explicit profile state for demos or BYOK setup. Importing
Benchmark evidence alone does not assume that the user has live cloud access.

## CLI

```text
metis-policy import <leaderboard_payload.json|artifact-dir> --out profile.json
metis-policy decide --profile profile.json --prompt "..." [--out decision.json]
metis-policy explain --decision decision.json
```

Useful decide options:

- `--preset <balanced|local_first|best_quality|cheapest|private>`
- `--local-only`
- `--cloud-only`
- `--strict-privacy`
- `--json`

## Schemas

Versioned JSON schemas live in `src/schema/json/`:

- `policy-profile.schema.json`
- `model-capability.schema.json`
- `user-preferences.schema.json`
- `route-decision.schema.json`
- `provider-account.schema.json`

The matching TypeScript contracts live in `src/schema/contracts.ts`.

## Product Positioning

Metis Policy is framed as **optimal routing**, not merely cost saving.

The best route can be local because it is private, fast enough, cheaper, offline,
or a first-choice model for the task. The best route can be cloud because the
task needs frontier capability, long context, better visual judgement, or higher
reliability. The policy explains that decision in plain English.

Frontend design is treated carefully: structural artifact generation can be
measured by Metis Benchmark, but visual quality may need human or judge review
before a local model becomes the default route.

## Non-Goals

- No desktop UI in this repo.
- No model inference.
- No benchmark collection.
- No hosted subscription billing implementation.
- No raw prompt/output upload by default.
- No claims that a saturated benchmark score equals general intelligence.

## Readiness Gate

Metis Policy is ready for Metis Orchestration when it satisfies
[`docs/READY_FOR_ORCHESTRATION.md`](docs/READY_FOR_ORCHESTRATION.md).

The real Electron app should consume this contract rather than invent routing
inside the UI.
