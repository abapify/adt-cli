## Why

The partial opt-in `sap_admin` facade already exposes exact read-only STRUST PSE
and certificate-list actions. Product parity now requires exactly the two typed
certificate mutations already implemented by production fine-grained MCP tools:
`certificates_upload` and `certificates_delete`. The facade must not grow a
coarse `certificates` action, generic `operation`/`parameters` dispatch, or any
other administration surface.

This slice reuses the exact fine-grained mutation behavior through shared MCP
certificate operation helpers. Fine-grained `upload_cert` and `delete_cert`
remain registered compatibility production tools.

## What Changes

- Extend the implemented `sap_admin` action enum to exactly `connect`,
  `disconnect`, `system_info`, `discovery`, `flp_list_catalogs`,
  `flp_list_groups`, `flp_list_tiles`, `flp_get_tile`,
  `certificates_list_pses`, `certificates_list`, `certificates_upload`,
  `certificates_delete` in that order.
- Extract exact upload/delete behavior into shared MCP certificate operation
  helpers. Fine-grained tools become thin adapters without changing valid-input
  endpoint selection, success JSON, validation order, or exact error prefixes.
- Add explicit static dispatch for exactly the two typed mutation actions.
- Validate action-specific facade input before client resolution or SAP I/O:
  upload requires non-empty `context`, `applic`, and `pem`; delete requires
  non-empty `context`, `applic`, and `certId`; unrelated, cross-action,
  unknown, mutation-leakage, and raw URI fields are rejected, never stripped.
- Document facade-only validation hardening. Fine-grained compatibility schemas
  require strings but do not require non-empty values; the facade does.
- Bind `sap_admin/certificates_upload` to existing
  `sap.strust.certificate.write` (`write`/`upsert`) and
  `sap_admin/certificates_delete` to existing
  `sap.strust.certificate.delete` (`destructive_delete`/`delete`). No divergent
  inventory identity is created.
- Preserve PEM secrecy in evidence: write-safety input projection may include
  only `context`/`applic` for upload and `context`/`applic`/`certId` for
  delete. PEM never enters write-safety evidence, audit evidence, logs,
  snapshots, docs, or examples beyond the existing small mock PEM in tests.
- Keep unknown/unimplemented actions, including coarse `certificates`, `gcts`,
  `rfc`, and generic dispatch, fail-closed unknown/write.
- Update benchmark projection truthfully: the two mutation actions are
  implemented, while `gcts`, `rfc`, and generic operation/parameters remain
  projection-only or unimplemented.
- Extend existing CLI↔MCP STRUST parity coverage so facade output equals
  fine-grained output. Canonical CLI commands already exist (`adt strust put`
  and `adt strust delete -y`), so no CLI commands are created and CLI↔facade
  parity is transitive mock evidence. CLI confirmation semantics remain CLI-only;
  MCP has no confirmation/activation/rollback semantics.

## Evidence Boundary

No live SAP/BTP system is available or claimed. Behavioral evidence is unit,
fixture, static-registration, CLI parity, and in-process mock HTTP evidence
only. Existing STRUST fixtures are explicitly TODO-synthetic because sapcli
uses RFC rather than ADT for STRUST and no real ADT capture was available. That
evidence is therefore weaker than ordinary sanitized SAP fixture evidence and
must not be represented as live validation or real ADT response-shape proof.

## Deliberately Deferred

`gcts`, `rfc`, coarse `certificates` dispatch, generic
`operation`/`parameters`, all other administration actions, CLI commands,
confirmation/activation/rollback semantics, real STRUST fixture backfill, and
live SAP/BTP validation remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial administration facade with exactly two
  typed STRUST certificate mutation actions while preserving fine-grained tools.
- `write-safety`: binds facade mutations to existing certificate write/delete
  inventory identities and preserves PEM-free input evidence.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, `adt-cli` parity tests,
  benchmark artifacts, generated MCP docs, and website docs. Existing
  `adt-fixtures` mock STRUST routes are reused.
- **Compatibility**: fine-grained `upload_cert` and `delete_cert` registration
  and public behavior remain unchanged for inputs valid under their documented
  schemas.
