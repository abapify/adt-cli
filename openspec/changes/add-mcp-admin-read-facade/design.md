## Context

Fine-grained `system_info` already delegates to `executeSystemInfoRead`. Fine-grained `discovery` currently embeds the same operation shape that the administration facade needs: resolve one client, call `client.adt.discovery.getDiscovery()`, extract workspaces, optionally apply a case-insensitive title substring filter, and preserve the historical output-shape distinction. The facade slice therefore has no new SAP behavior to design; its design work is validation, exact identity binding, registration, and truthful evidence.

## Decisions

### Exact shared operations are the only behavior source

`executeSystemInfoRead` remains unchanged and is reused. Discovery operation logic is extracted into `executeDiscoveryRead`; fine-grained `discovery` and facade `sap_admin/discovery` both call it. This avoids copied endpoint logic and preserves error prefixes and output shapes by construction.

### Intentional alias, not replacement

`sap_read/system_info` remains the compatibility read-slice surface. `sap_admin/system_info` is an intentional exact alias because the projected administration surface also needs system inspection. No redirect, deprecation, or behavior divergence is introduced.

### Static action dispatch and exact validation

The facade uses a switch over exactly `system_info` and `discovery`. There is no arbitrary dynamic dispatch and no generic `operation`/`parameters` input. Validation uses exact action-specific schemas plus the shared facade-validation helper extended with an exact allowed-field list where needed. Validation occurs before client resolution or SAP I/O.

Destination mode rewrites public schemas into strict canonical schemas. Non-destination registration also exposes a strict union schema for declared fields; action-specific validation then rejects cross-action or otherwise irrelevant declared input before client resolution rather than relying on silent stripping.

### Sparse exact read inventory

The shared write-safety read inventory is intentionally sparse. Because positive lexical classification cannot prove that an operation named `sap_admin` is read-only, this slice adds exact inventory bindings only for `sap_admin#system_info` and `sap_admin#discovery`. Unknown or unimplemented actions still evaluate as write-class/unknown and fail closed. Connect/disconnect are not bound as administration facade actions.

### Evidence boundary

All executable evidence is local: in-process MCP SDK registration, mock ADT HTTP fixtures, direct policy evaluation, and CLI parity harness tests. CLI `adt info`/`adt discovery` remains human-oriented output; MCP remains a JSON text payload. No exact stdout JSON parity or live SAP/BTP validation is claimed.

## Alternatives considered

- **Implement generic `operation`/`parameters` now**: rejected because it would hide action semantics, encourage arbitrary dynamic dispatch, and exceed the scoped read-only slice.
- **Register `sap_admin` in `full`**: rejected because facades are opt-in and the production default remains unchanged.
- **Treat positive read classification as sufficient write-safety evidence**: rejected because `sap_admin` is not intrinsically read-shaped and administration action names can conceal mutations; exact inventory binding is required.
