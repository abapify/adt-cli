## Why

The partial opt-in `sap_admin` facade currently exposes session lifecycle,
system/discovery reads, typed FLP reads, and typed STRUST inventory actions.
Product parity now requires exactly one additional typed ancillary-service
action already implemented by the production fine-grained MCP tool `call_rfc`:
`rfc`. The facade must not grow `gcts`, generic `operation`/`parameters`
service dispatch, coarse `certificates`, or any other administration surface.

This slice reuses exact fine-grained RFC behavior through a shared MCP RFC
operation helper. Fine-grained `call_rfc` remains a registered compatibility
production tool.

## What Changes

- Extend the implemented `sap_admin` action enum to exactly `connect`,
  `disconnect`, `system_info`, `discovery`, `flp_list_catalogs`,
  `flp_list_groups`, `flp_list_tiles`, `flp_get_tile`,
  `certificates_list_pses`, `certificates_list`, `certificates_upload`,
  `certificates_delete`, `rfc` in that order.
- Extract exact RFC invocation behavior into a shared MCP RFC operation helper.
  Fine-grained `call_rfc` becomes a thin adapter without changing valid-input
  endpoint/client selection, success JSON, validation order, structured
  `SOAP_FAULT`/`TRANSPORT_UNAVAILABLE` output shapes, or the exact generic
  `call_rfc failed:` error prefix.
- Add explicit static dispatch for exactly the typed `rfc` action. Action names
  are never dynamic function or endpoint keys.
- Validate action-specific facade input before client resolution or SAP I/O:
  `rfc` accepts connection/session routing fields plus required non-empty
  `functionModule` and optional object-valued `parameters`; unrelated,
  cross-action, unknown, mutation-leakage, and raw URI fields are rejected,
  never stripped.
- Document facade-only validation hardening: fine-grained compatibility input
  only requires `functionModule` to be a string, while the facade requires a
  non-empty string before client resolution.
- Bind `sap_admin/rfc` exactly to existing `sap.execution.rfc_call`
  (`external_side_effects`/`external_call`). No divergent inventory identity is
  created.
- Preserve RFC payload secrecy in evidence: facade write-safety input evidence
  is empty for this action. RFC `parameters` and arbitrary payload values are
  never copied into write-safety input evidence, audit evidence, logs, test
  snapshots, or documentation examples beyond the existing small mock
  `REQUTEXT=hello` parity input. `functionModule` is not object type/object
  name policy evidence.
- Keep unknown/unimplemented actions, including coarse `certificates`, `gcts`,
  and generic dispatch, fail-closed unknown/write.
- Update benchmark projection truthfully: `rfc` is implemented in the partial
  production facade, while `gcts` and generic operation/parameters remain
  projection-only or unimplemented.
- Extend existing CLI↔MCP RFC parity coverage so facade output equals
  fine-grained output. Canonical CLI command `adt rfc` already exists, so no
  CLI command is created and CLI↔facade parity is transitive mock evidence.

## Evidence Boundary

No live SAP/BTP system is available or claimed. Behavioral evidence is unit,
fixture, static-registration, CLI parity, and in-process mock HTTP evidence
only. The mock `/sap/bc/soap/rfc` route is synthetic and covers only
STFC_CONNECTION-like echo behavior; it does not parse arbitrary RFC request
payloads, prove real SAP function-module behavior, or prove live endpoint
availability.

## Deliberately Deferred

`gcts`, coarse `certificates` dispatch, generic `operation`/`parameters`, all
other administration actions, CLI commands, confirmation/activation/rollback
semantics, real RFC fixture backfill, and live SAP/BTP validation remain out of
scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial administration facade with exactly one
  typed RFC invocation action while preserving fine-grained `call_rfc`.
- `write-safety`: binds the facade RFC action to the existing RFC external
  execution inventory identity and preserves empty input evidence.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, `adt-cli` parity tests,
  benchmark artifacts, generated MCP docs, and website docs. Existing
  `adt-fixtures` mock SOAP-RFC routes are reused.
- **Compatibility**: fine-grained `call_rfc` registration and public behavior
  remain unchanged for inputs valid under its documented schema.
