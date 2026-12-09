# Tasks

## Implementation

- [x] Flip the absent default in `resolveMcpToolSurface` from `full` to `facade`; preserve exact modes, option-over-env precedence, and invalid fail-fast.
- [x] Align internal registration helper defaults and server option documentation to the facade default without duplicating facade registration logic.
- [x] Rewrite facade tool descriptions and schema field descriptions from `EXPERIMENTAL partial` language to truthful canonical production language while preserving safety warnings and exact action boundaries.
- [x] Redesign the benchmark artifact to schema v4: full fine-grained baseline, implemented production facade, optimized projection target, baseline-vs-facade comparison, bidirectional mechanical action coverage proof, and initial ratchet schema budgets with explicit constants.
- [x] Enforce schema budgets and production/projection facade action coverage in the benchmark test and the `mcp-ergonomics:check` command with deterministic failure messages, and wire that check into CI as an ungated deterministic product-surface gate.
- [x] Audit and update tests/embedded server construction that assumed implicit `full`: fine-grained coverage explicitly selects `full`/`both`; default-surface tests assert facade; signed ADT Server and current Pilot consumers explicitly select the advanced fine-grained surface.
- [x] Regenerate benchmark artifacts and MCP docs through owning commands/generators.
- [x] Update `packages/adt-mcp/README.md`, `docs/deployment/mcp-http.md`, `website/docs/mcp/overview.md`, `website/docs/mcp/ergonomics-benchmark.md`, generated per-tool surface-availability notes, and Docker Compose migration configuration with the new default, escape hatches, precedence, fail-fast behavior, migration impact, and truthful boundaries.

## Verification

- [x] `bunx openspec validate make-mcp-facade-default --strict`
- [x] Focused adt-mcp tests for tool surface, benchmark, HTTP/integration/invocation behavior affected by the default.
- [x] `bunx nx run-many -t test,typecheck,lint,build -p adt-services,adt-mcp,adt-cli,@abapify/adt-fixtures --skip-nx-cache`
- [x] `bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache`
- [x] `bunx nx run docs-gen:docs:check --skip-nx-cache`
- [x] `bunx nx run website:build --skip-nx-cache`
- [x] `bunx nx format:write` and `bunx nx format:check`
- [x] `git diff --check`
