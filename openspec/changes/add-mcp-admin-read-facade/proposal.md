## Why

The benchmark projection names `sap_admin` as the end-state administration facade, but no production `sap_admin` tool exists. The smallest useful product-parity slice is read-only administration inspection: SAP system information and ADT service discovery. Both behaviors already exist as fine-grained MCP tools, so the facade must reuse those exact implementations instead of copying endpoint logic or inventing administration behavior.

## What Changes

- Add an opt-in partial `sap_admin` facade whose exact public action enum is `system_info` and `discovery` in that order.
- Register `sap_admin` only when `toolSurface` is `facade` or `both`; the production default `full` surface remains unchanged.
- Extract the existing fine-grained `discovery` operation into a shared MCP read-operation helper and make fine-grained `discovery` a thin adapter over it with unchanged success, filter, output-shape, and error behavior.
- Reuse the existing shared `executeSystemInfoRead` implementation exactly; do not copy system-info logic and do not remove or alter compatibility `sap_read/system_info`.
- Implement strict action-specific validation before client resolution or SAP I/O. `system_info` accepts only optional `scope` (`session`, `system`, or `both`) plus connection/session routing fields; `discovery` accepts only optional string `filter` plus connection/session routing fields. Cross-action fields, raw URI escape hatches, and unknown fields are rejected before client resolution.
- Use explicit static action dispatch. Do not implement generic `operation`/`parameters`, `connect`, `disconnect`, `gcts`, `rfc`, `flp`, `certificates`, or any other administration action.
- Add exact write-safety inventory bindings and destination operation classification for the two read actions. Unknown or unimplemented `sap_admin` actions remain fail-closed write-class unknowns.
- Update mock/fixture-backed MCP, CLI parity, registration, write-safety, and destination-scope evidence. No live SAP/BTP validation is claimed.
- Update benchmark/projection text and input-schema fields truthfully, regenerate benchmark artifacts and generated MCP documentation through owning generators, and build the website if generated documentation changes.

## Boundaries

- `sap_read/system_info` remains the compatibility read-slice surface; `sap_admin/system_info` is an intentional exact alias in this slice.
- CLI `adt info` and `adt discovery` output is human-oriented, while MCP output is a JSON text payload. Parity evidence is behavioral/semantic only; exact stdout JSON parity is not claimed.
- All validation evidence uses in-process mocks/fixtures/unit tests. No live SAP or BTP system is available or validated.
- This slice does not bind, implement, or claim `connect`/`disconnect` administration actions; existing transport-control `sap_connect`/`sap_disconnect` tools are unchanged.
- Unknown-operation write-safety behavior is not weakened.

## Capabilities

### Modified Capabilities

- `adt-mcp`: adds the first opt-in partial read-only administration facade slice while preserving exact fine-grained behavior.
- `write-safety`: adds exact sparse read inventory coverage and fail-closed classification evidence for the two facade read actions.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, `adt-cli` tests, generated benchmark/docs artifacts, website generated documentation.
- **Out of scope**: live SAP/BTP validation, CLI command changes, generic administration operation dispatch, ancillary service administration, session connect/disconnect implementation, and default-surface changes.
