# Ready For Orchestration

This is the gate that decides when `metis-policy` is mature enough for
`metis-orchestration` to begin as a real product rather than a visual prototype.

## Status

Initial gate: **passed for the v0.1 deterministic CLI contract**.

Verified on 2026-06-28 with:

```powershell
npm.cmd test
npm.cmd run demo
node dist/src/cli.js import "C:\Users\nirke\OneDrive\Documents\Metis\results\ornith_v1_full_20260628_115150\20260628_115154\leaderboard_payload.json" --out "$env:TEMP\metis-policy-real-profile.json"
node dist/src/cli.js decide --profile "$env:TEMP\metis-policy-real-profile.json" --prompt "Summarise these notes into five bullets." --out "$env:TEMP\metis-policy-real-decision.json"
```

## Required Gate

Metis Policy is ready for Orchestration when all of these are true:

- [x] `PolicyProfile` schema exists and is versioned.
- [x] `RouteDecision` schema exists and is versioned.
- [x] A CLI can import a Metis Benchmark `leaderboard_payload.json`.
- [x] The importer records where each capability claim came from.
- [x] The policy can classify at least these task types:
  - summarisation
  - coding
  - frontend_design
  - long_context
  - private_sensitive
  - general_chat
- [x] The policy can choose among:
  - local Ollama model
  - connected cloud/API model
  - router preset
  - manual override
- [x] Every decision includes:
  - selected route
  - confidence
  - fallback route
  - plain-English reason
  - cited benchmark or config evidence
  - policy version
- [x] User preferences affect routing:
  - best quality
  - local-first
  - cheapest
  - privacy-first
  - balanced
- [x] Prompt privacy detection can force or recommend local-only handling.
- [x] Long-context detection can avoid local models with measured spill/cliff risk.
- [x] Frontend-design routing can express uncertainty when visual judgement is
  not measured or not judge-validated.
- [x] No provider prices are hardcoded in source code.
- [x] No raw benchmark outputs are required for ordinary policy import.
- [x] Tests cover the main routing branches and failure/fallback behavior.
- [x] A demo profile and prompt fixture show a full decision end to end.

## Demo Command

The public demo is terminal-first:

```powershell
npm.cmd run demo
```

Equivalent expanded commands:

```powershell
npm.cmd run build
node dist/src/cli.js import examples/metis-qwen3-8b-leaderboard-payload.json --out profile.json --connect-provider anthropic:claude-sonnet-4-6:frontier:200000
node dist/src/cli.js decide --profile profile.json --prompt "Summarise these notes into five bullets." --out decision.json
```

Expected shape:

```text
Route: local / ollama / qwen3:8b
Confidence: 0.87
Fallback: cloud / anthropic / claude-sonnet-4-6
Reason: local / ollama / qwen3:8b is selected for summarisation because it has
strong quality evidence, acceptable measured speed, low configured cost
pressure, local privacy.
Evidence:
- Prompt classified as summarisation...
- qwen3:8b summarisation category mean 0.93.
- qwen3:8b mean decode speed 38.10 tok/s on this hardware.
```

## What This Gate Does Not Mean

The v0.1 gate means Orchestration can start consuming a stable route-decision
contract. It does not mean the policy is final.

Known follow-up work:

- ingest optional context-scale and step-depth artifacts when Benchmark exports
  them through privacy-safe payloads
- add user-editable task overrides for model substitution in the future policy
  graph
- add provider price profiles as user/config data, not hardcoded source values
- add schema validation in the CLI once the contract evolves past the first
  deterministic version
- add richer frontend-design evidence when judge/human visual scoring is present

## Not Ready If

Metis Policy is not ready for Orchestration if any of these become true again:

- The route decision is just a hardcoded model name.
- The policy cannot explain why it chose a route.
- The explanation does not cite benchmark evidence or user config.
- The policy requires raw model outputs to work.
- The first useful behavior only exists inside a UI mock.
- The policy cannot gracefully handle missing local benchmark data.
- The policy treats local models only as cheap fallbacks instead of possible
  first-choice routes.

## After This Gate

Once the gate passes, create `metis-orchestration` as a separate repo and build:

1. Electron shell.
2. Chat interface.
3. Router/model selector near the send button.
4. Policy graph / skill-tree view.
5. BYOK provider setup.
6. Optional paid-router provider integration.
7. Local Ollama connector.
8. Prompt-injection/context-injection layer based on `RouteDecision`.
