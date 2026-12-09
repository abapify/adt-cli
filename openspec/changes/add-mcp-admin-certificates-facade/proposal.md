## Why

The opt-in `sap_admin` facade already exposes session lifecycle control,
system-info/discovery reads, and four typed read-only FLP actions. Fine-grained
production MCP tools also implement read-only STRUST Personal Security
Environment (PSE) and certificate-list behavior. Product parity requires those
exact read operations to be available through the administration facade without
introducing a coarse `certificates` action or generic
`operation`/`parameters` dispatch surface.

This slice adds exactly two typed actions — `certificates_list_pses` and
`certificates_list` — as aliases over one shared MCP operation implementation
used by fine-grained `list_pses` and `list_certs`. Certificate upload/delete,
`gcts`, `rfc`, and every other administration surface remain unimplemented.

## What Changes

- Extend the implemented `sap_admin` action enum to exactly `connect`,
  `disconnect`, `system_info`, `discovery`, `flp_list_catalogs`,
  `flp_list_groups`, `flp_list_tiles`, `flp_get_tile`,
  `certificates_list_pses`, `certificates_list` in that order.
- Extract the existing fine-grained STRUST read behavior into shared MCP
  certificate operation helpers. Fine-grained `list_pses` and `list_certs`
  remain registered production tools and become thin adapters with unchanged
  behavior.
- Implement the two facade actions with explicit static dispatch only. There is
  no coarse `certificates` action and no generic `operation`/`parameters`
  dispatcher.
- Validate action-specific inputs before client resolution or SAP I/O:
  `certificates_list_pses` accepts connection/session routing fields only;
  `certificates_list` additionally requires non-empty `context` and `applic`.
  Unknown, irrelevant, cross-action, certificate-mutation, and raw URI fields
  are rejected rather than stripped.
- Document facade-only validation hardening: because the facade applies
  action-specific validation after the shared transport schema, missing or
  empty `context`/`applic` are rejected before client resolution. This is stricter in validation ordering/explicitness than
  the legacy fine-grained schema but does not change valid-input behavior.
- Preserve exact typed-contract endpoint selection, success JSON, and
  compatibility `list_pses failed:` / `list_certs failed:` error-prefix
  behavior for inputs valid under the facade contract.
- Classify exactly these two facade actions as reads and bind them to exact
  read/none write-safety inventory controls. `connect`/`disconnect` retain
  their existing transport-control local-state inventory and carveout;
  unknown or unimplemented administration actions, including coarse
  `certificates`, certificate upload/delete, `gcts`, `rfc`, and generic
  dispatch, still fail closed.
- Update benchmark projection language and artifacts so the former coarse
  projection-only `certificates` action is replaced by exact typed certificate
  actions. `certificates_upload` and `certificates_delete` may appear only as
  unimplemented end-state projection actions; `gcts`, `rfc`, and generic
  operation/parameters remain projection-only.
- Document the CLI boundary truthfully: exact canonical CLI commands already
  exist (`adt strust list --json` and `adt strust get SSLC DFAULT --json`), so
  this slice creates no CLI command. Existing mock parity covers those CLI
  commands against fine-grained MCP tools, and facade equality evidence makes
  facade parity transitive rather than introducing a new CLI surface.

## Evidence Boundary

No live SAP/BTP system is available or claimed. Behavioral evidence is unit,
fixture, static-registration, CLI parity, and in-process mock HTTP evidence
only. The existing STRUST fixtures are explicitly TODO-synthetic: sapcli uses
RFC rather than ADT for STRUST, and no real ADT capture was available. The
evidence boundary is therefore weaker than ordinary sanitized SAP fixtures and
must not be represented as live validation or real ADT response-shape proof.

## Deliberately Deferred

Certificate upload/delete, `gcts`, `rfc`, coarse `certificates` dispatch,
generic `operation`/`parameters`, every other administration action, CLI
commands, default MCP surface changes, real STRUST fixture backfill, and live
SAP/BTP validation remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial administration facade with exactly two
  typed read-only STRUST certificate/PSE actions while preserving all
  fine-grained STRUST tools and the existing session/system/discovery/FLP
  behavior.
- `write-safety`: records exact read/none bindings for the two facade
  certificate read actions without weakening the transport-control inventory
  treatment of session connect/disconnect or fail-closed unknown behavior.

## Impact

- **Affected packages**: `adt-mcp` shared certificate operations, facade
  registration, validation, scope catalogue, tests, benchmark source/artifacts,
  README; `adt-services` write-safety inventory; `adt-cli` STRUST parity test;
  generated MCP reference docs and website overview. Existing `adt-fixtures`
  mock STRUST routes are reused without behavioral changes.
- **Out of scope**: certificate mutations, ancillary administration beyond the
  two typed reads, generic dispatch, CLI commands, real fixture replacement,
  and live system validation.
- **Compatibility**: fine-grained `list_pses` and `list_certs` registration,
  endpoint selection, success payloads, and compatibility error prefixes remain
  unchanged for valid inputs. Existing `connect`, `disconnect`, `system_info`,
  `discovery`, and FLP facade behavior remains unchanged.
