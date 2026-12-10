# Tasks

- [x] 1. Implement strict per-user quota configuration resolution, CLI flag/env wiring, and embedded HTTP server precedence.
- [x] 2. Reuse or extract the generic fixed-window limiter without changing Layer-1 behavior, and implement canonical SHA-256 session identity bucket keying.
- [x] 3. Implement shared-handler quota admission in ordinary and destination/scoped composition with correct pre-write-safety/pre-scope ordering.
- [x] 4. Add deterministic MCP tool-error denial results and preserve disabled/no-op and direct/stdio exemption behavior.
- [x] 5. Add focused unit and in-memory regression tests for parsing, precedence, keying, buckets, rollover, bounded memory, ordering, downstream side-effect avoidance, and stdio/direct exemption.
- [x] 6. Add loopback Streamable HTTP integration coverage for distinct proxy users, anonymous sharing, MCP tool error rather than HTTP 429, and controlled clock behavior.
- [x] 7. Update MCP HTTP deployment documentation, package README/config examples, website security page, and ARC comparison page with truthful Layer-1/Layer-2 boundaries.
- [x] 8. Run strict OpenSpec validation, focused tests, adt-mcp test/typecheck/lint/build, relevant docs checks, formatting, and inspect the complete diff.
