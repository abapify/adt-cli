## Why

The projected `sap_admin` administration facade orders its session lifecycle actions before inspection actions, but the production partial facade currently implements only `system_info` and `discovery`. HTTP MCP callers therefore must leave facade mode or mix surfaces to bind and release the MCP-scoped SAP session. The smallest product-parity slice is to expose exactly `connect` and `disconnect` through `sap_admin` as aliases of the existing production fine-grained `sap_connect` and `sap_disconnect` behavior.

These actions are MCP transport/session control-plane lifecycle operations. They are not SAP repository reads or writes and they have no CLI counterpart. The implementation must therefore reuse the exact fine-grained MCP operation logic, preserve the transport-control write-safety carveout only for these exact actions, and truthfully keep their local-state mutation inventory entries.

## What Changes

- Extend `SAP_ADMIN_ACTIONS` to exactly `connect`, `disconnect`, `system_info`, and `discovery` in that order.
- Extract the exact connect/disconnect operation logic into shared MCP helpers and make fine-grained `sap_connect`/`sap_disconnect` thin adapters over those helpers without changing public behavior, output JSON, or error text.
- Add explicit static `sap_admin` dispatch branches for `connect` and `disconnect`; do not implement generic `operation`/`parameters` or arbitrary dynamic dispatch.
- Validate action-specific inputs before client resolution or SAP I/O:
  - `connect` accepts only connection/session routing fields (`destination` where destination mode injects it, `baseUrl`, `client`, `username`, `password`, `systemId`) plus `action`.
  - `disconnect` accepts only session-control input (`action`, plus `destination` where destination mode injects it). Connection-selection fields are intentionally rejected rather than silently interpreted as session selectors.
  - Existing `system_info`/`discovery` validation and behavior remain unchanged.
- Preserve exact valid-input behavior through delegation, including destination prewarm/release, explicit-baseUrl and systemId resolution, mutual exclusion rejection, stdio/no-session errors, idempotent reconnect, mismatching-system rejection, discovery verification, session registry creation, changeset rollback-on-close, JSON keys, and error prefixes.
- Add exact `sap_admin#connect` and `sap_admin#disconnect` surface bindings to the existing `sap.session.connect` and `sap.session.disconnect` local-state inventory entries. Do not reclassify those entries as repository reads/writes.
- Implement an action-aware transport-control carveout so exactly `sap_admin/connect` and `sap_admin/disconnect` have the same initial write-safety evaluation behavior as fine-grained `sap_connect`/`sap_disconnect`; all other admin actions still evaluate normally.
- Classify exactly `connect` and `disconnect` as read-class operations in the MCP destination/scope catalogue, matching fine-grained session lifecycle access treatment. Unknown/unimplemented admin actions continue to fail closed as write.
- Extend mock/fixture-backed HTTP integration evidence to cover facade/both surfaces: facade connect binds a session, facade system_info reuses it, facade disconnect releases it, idempotent disconnect works without a session, and at least one exact connect error boundary matches fine-grained behavior.
- Update benchmark/projection text, generated benchmark artifacts, and generated MCP documentation truthfully. Build the website because generated docs change.

## Boundaries

- Only `connect` and `disconnect` are added in this slice. `gcts`, `rfc`, `flp`, `certificates`, generic `operation`/`parameters`, ancillary-service administration, and every other administration action remain unimplemented.
- Fine-grained `sap_connect` and `sap_disconnect` remain registered production compatibility tools with unchanged registration and public behavior.
- Session lifecycle is MCP transport control-plane infrastructure, not a CLI operation. No CLI command is created and no CLI↔MCP parity is claimed for these two actions. HTTP integration behavior tests are the correct parity evidence for fine-grained versus facade MCP surfaces.
- The strict rejection of irrelevant facade fields is intentional facade hardening. Inputs are never silently stripped or reinterpreted.
- Validation strictness does not change valid-input behavior or exact fine-grained output/error compatibility.
- No live SAP/BTP system is available. All evidence is unit, in-process MCP, mock/fixture-backed HTTP, or generated-artifact evidence; no live validation is claimed.

## Capabilities

### Modified Capabilities

- `adt-mcp`: extends the partial administration facade with exact session-control aliases over shared operation implementations.
- `write-safety`: binds facade session lifecycle actions to truthful local-state inventory entries and narrows the transport-control carveout by exact action.

## Impact

- **Affected packages/artifacts**: `adt-mcp`, `adt-services` inventory, `adt-cli` test surface where applicable, benchmark artifacts, generated MCP docs, website build output.
- **Out of scope**: CLI commands, live SAP/BTP validation, ancillary-service administration, generic dispatch, changes to default `full` surface membership, removal of fine-grained tools, and implementation of any admin action beyond connect/disconnect.
