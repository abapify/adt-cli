# Tasks

- [x] 1. Implement and publicly export the dependency-free FIFO abortable semaphore in `packages/adt-client`.
- [x] 2. Add `sapRequestSemaphore` adapter configuration and integrate it into `adapter.request` and `readTextBounded` without SAML/session reentrancy deadlock or unbounded handshake failure cleanup.
- [x] 3. Add deterministic adt-client tests for FIFO ordering, max concurrency, release on throw, inspection, queued abort, adapter serialization, SAML retry, successful and failed write handshakes, bounded reads, adapter-reentrant plugins, and cancellation before network work.
- [x] 4. Implement strict MCP SAP concurrency configuration resolution, CLI flag/env wiring, embedded precedence, and ambiguity rejection.
- [x] 5. Wire one shared semaphore through `createMcpServer` default client factories and exactly one shared limiter through each HTTP handler across all sessions.
- [x] 6. Add MCP tests for config parsing/precedence/fail-fast, default client sharing, HTTP cross-session sharing, pre-client denial avoidance, cancellation behavior where practical, stdio boundary, and direct composition truthfulness.
- [x] 7. Update MCP README, HTTP deployment guide, environment and compose examples, website security page, and ARC comparison page with accurate scope, sizing, cancellation, ownership, and non-goal language.
- [x] 8. Run strict OpenSpec validation, adt-client/adt-mcp tests, typecheck, lint, build, formatting, and diff checks; inspect the complete diff.
- [x] 9. Wire the supported signed ADT Server MCP runtime so broker-created destination-context clients and the embedded HTTP MCP handler share one semaphore, and add focused downstream regression coverage.
- [x] 10. Preserve the configured UAA host allowlist in broker-created destination-context clients and prove rejection before OAuth token network work.
