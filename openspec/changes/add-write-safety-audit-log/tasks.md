# Tasks

- [x] Add shared audit event contract, event selection/construction, configuration validation, and synchronous JSONL sink in `adt-services`
- [x] Extend write-safety runtime context and effective-transport interceptor for correlation-aware pre-dispatch audit with exact failure semantics
- [x] Wire the CLI Commander write-safety boundary to the shared audit logic and environment configuration
- [x] Wire MCP wrapper/destination beforeExecution and server/HTTP options, including truthful trusted identity propagation where available
- [x] Add unit/integration/mock tests for schema shape, redaction, sink behavior, selection, failure semantics, CLI, MCP, effective transport, principal truthfulness, and stdout isolation
- [x] Update website security/write-safety documentation for implemented behavior and explicit boundaries
- [x] Run strict OpenSpec validation, package tests/typecheck/lint/builds, website build if docs changed, formatting, and `git diff --check`
