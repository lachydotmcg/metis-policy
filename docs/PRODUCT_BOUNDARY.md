# Product Boundary

## Metis Benchmark

Measures model behavior.

Responsibilities:

- run local and cloud models
- capture hardware telemetry
- score outputs
- generate reports
- export privacy-safe benchmark payloads
- maintain frozen suites

Does not:

- route live user prompts
- execute user workflows
- sell subscriptions
- render the orchestration app

## Metis Policy

Decides where work should go.

Responsibilities:

- import benchmark evidence
- understand user preferences
- classify prompt/task type
- rank local/cloud/manual routes
- explain decisions
- emit versioned policy profiles and route decisions

Does not:

- run model inference
- benchmark models
- own the desktop UI
- manage provider billing directly
- upload raw prompts by default

## Metis Orchestration

Executes policy decisions.

Responsibilities:

- desktop/mobile/web product experience
- chat interface
- local/cloud provider connectors
- router/model selector
- editable policy graph
- skill/reference/context library
- prompt and context injection
- subscriptions/BYOK UX

Does not:

- mutate benchmark evidence
- silently hide routing reasons
- pretend unmeasured local capability is proven
