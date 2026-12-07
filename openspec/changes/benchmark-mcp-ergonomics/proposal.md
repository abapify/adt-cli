## Why

The current MCP surface exposes many fine-grained tools. The product direction under evaluation is a smaller intent-based facade, but the trade-off currently lacks reproducible repository evidence. Without a benchmark artifact, tool count, serialized schema cost, and canonical workflow round trips drift as tools are added or schemas change.

## What Changes

- Add a deterministic MCP ergonomics benchmark that connects to the real in-process `createMcpServer()` tool surface through the MCP SDK and measures the advertised `tools/list` result without contacting SAP.
- Define canonical scripted agent tasks across read, search, safe source modification, activation, ATC/AUnit quality, transport inspect/create, object creation/checkin, and dependency/navigation workflows.
- Record exact current tool count, compact serialized `tools/list` UTF-8 bytes/characters, input-schema UTF-8 bytes/characters, and a clearly labelled approximate characters-per-token heuristic.
- Model the proposed intent-based facade (`sap_read`, `sap_search`, `sap_write`, `sap_activate`, `sap_quality`, `sap_transport`, `sap_navigate`, and one admin/manage tool) as benchmark projection data only; do not register or implement those production tools.
- Emit deterministic machine-readable JSON and human-readable Markdown artifacts suitable for docs/website publication.
- Add freshness/regression coverage and Nx targets so the committed artifact is regenerated or fails validation when the real MCP tool surface changes.
- Document how to rerun the benchmark and explicitly state evidence boundaries: no live SAP validation, no real LLM success measurement, and no inferred tool-selection error rate.

## Impact

- Affected specs: `adt-mcp`
- Affected code: `packages/adt-mcp` benchmark source, tests, Nx target metadata, generated benchmark artifacts, and MCP documentation.
- Runtime behavior is unchanged. The intent facade exists only as projection data in the benchmark artifact.
- The benchmark is deterministic and offline. It inspects tool registration through in-memory MCP transport and never creates an ADT client or performs a SAP request.
