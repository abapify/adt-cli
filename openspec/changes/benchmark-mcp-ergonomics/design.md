## Decision

Implement the benchmark inside `packages/adt-mcp` because the measurement target is the real MCP registration surface owned by that package. The runner uses `createMcpServer()` with a client factory that throws if invoked, connects an MCP SDK `Client` over `InMemoryTransport`, and calls `listTools()`. No stdio subprocess, HTTP listener, mock SAP server, or live SAP system is needed for surface measurement; in-memory transport is already the package's established offline integration-test pattern.

The benchmark has three separate data layers:

1. **Measured current surface** — exact values derived from the real advertised MCP `tools/list` result at runtime: count, compact JSON serialization size, input-schema size, and per-tool schema sizes. Token count is intentionally approximate and uses the explicit heuristic `ceil(characters / 4)`.
2. **Canonical task model** — curated deterministic scripts. A round trip means one MCP `tools/call` invocation in a correct scripted sequence. MCP `initialize`, `tools/list`, HTTP session establishment (`sap_connect`), and disconnect are excluded; the artifact states this baseline. The model validates that every referenced current tool is advertised by the measured surface.
3. **Facade projection** — benchmark-only descriptor data for the proposed intent shape. It is never registered on an MCP server and is labelled `projection_only_not_implemented`. Its byte measurements are exact only for the projection descriptor artifact, not for a future production implementation. Production schema verbosity, runtime routing, validation errors, and authorization behavior may change the final cost.

## Artifact and freshness strategy

The runner renders deterministic JSON and Markdown with no timestamps or random values. Committed artifacts live under `packages/adt-mcp/benchmark/generated/`:

- `mcp-ergonomics-benchmark.json`
- `mcp-ergonomics-benchmark.md`

`mcp-ergonomics:update` rewrites both artifacts. `mcp-ergonomics:check` recomputes them in memory and fails if the committed bytes differ. A Vitest regression test performs the same freshness comparison and validates canonical coverage, evidence paths, projection labelling, and absence of facade production tool registration.

## Evidence boundaries

The artifact must be publishable without implying more evidence than exists:

- no live SAP validation is performed or claimed;
- fixture/mock integration tests are evidence for adapter behavior only where cited, not live-system behavior;
- scripted round trips measure the minimum correct sequence encoded by the benchmark, not the probability that a real LLM chooses that sequence;
- tool-selection error rate is not measured and must not be inferred from static schema metrics;
- facade numbers are projections and not implemented product behavior.

## Risks / trade-offs

- Canonical tasks are curated and therefore involve judgment. Machine validation can guarantee coverage and freshness, not task universality.
- Projection schema size is sensitive to wording and schema granularity. The benchmark mitigates this by publishing the projection descriptors and labelling their cost as projection-artifact cost rather than implementation cost.
- Token estimation is a rough heuristic because tokenization is model-specific. The artifact exposes exact bytes/characters as the primary measurement.
