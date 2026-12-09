## Why

The partial opt-in `sap_admin` facade currently exposes session lifecycle,
system/discovery reads, typed FLP reads, typed STRUST inventory actions, and
typed RFC invocation. Product parity now requires exactly six typed read-only
gCTS actions already implemented by production fine-grained MCP tools:
`gcts_list_repos`, `gcts_get_repo`, `gcts_list_branches`, `gcts_log`,
`gcts_config_get`, and `gcts_config_list`. The facade must not grow coarse
`gcts`, mutating gCTS actions, `gcts_config_set`, `gcts_config_unset`, generic
`operation`/`parameters` service dispatch, or any other administration surface.

This slice reuses exact fine-grained read behavior through shared MCP gCTS
operation helpers. Fine-grained gCTS tools remain registered compatibility
production tools with unchanged behavior.

## What Changes

- Extend the implemented `sap_admin` action enum to exactly `connect`,
  `disconnect`, `system_info`, `discovery`, `flp_list_catalogs`,
  `flp_list_groups`, `flp_list_tiles`, `flp_get_tile`,
  `certificates_list_pses`, `certificates_list`, `certificates_upload`,
  `certificates_delete`, `rfc`, `gcts_list_repos`, `gcts_get_repo`,
  `gcts_list_branches`, `gcts_log`, `gcts_config_get`, `gcts_config_list` in
  that order.
- Extract exact read behavior from fine-grained gCTS handlers into a shared MCP
  gCTS operation module. Fine-grained tools become thin adapters without
  changing valid-input endpoint/client selection, output JSON, externally
  visible validation/error ordering, or exact error prefixes.
- Add explicit static dispatch for exactly the six typed read-only actions.
  Action names are never dynamic function or endpoint keys.
- Validate action-specific facade input before client resolution or SAP I/O.
  `gcts_list_repos` accepts routing fields only. The other repository reads
  accept routing fields plus required non-empty `rid`; `gcts_config_get` also
  accepts required non-empty `key`. Unrelated, cross-action, unknown,
  mutation-leakage, and raw URI fields are rejected, never stripped.
- Document facade-only validation hardening: fine-grained compatibility schemas
  require repository ids and config keys only as strings where present, while
  the facade requires non-empty values before client resolution.
- Implement `gcts_config_get` and `gcts_config_list` as exact typed aliases
  over fine-grained `gcts_config` `action=get` and `action=list` behavior.
- Classify all six actions as read in scope and destination projections.
- Bind the four non-config reads exactly to the existing admin facade read
  inventory identity. Bind both config reads exactly to the existing
  `control.read.gcts_config` inventory identity alongside fine-grained
  `get`/`list`, without weakening the mixed-action inventory for `set`/`unset`.
- Keep unknown/unimplemented actions, including coarse `gcts`, mutating gCTS
  names, `gcts_config_set`, `gcts_config_unset`, and generic dispatch,
  fail-closed unknown/write.
- Update benchmark projection truthfully: the six typed read-only actions are
  implemented in the partial production facade, while coarse `gcts`, mutating
  gCTS operations, and generic operation/parameters remain projection-only or
  unimplemented.
- Extend existing CLI↔MCP gCTS parity coverage so facade output equals
  fine-grained output. Canonical read-only CLI commands already exist, so no
  CLI command is created and CLI↔facade parity is transitive mock evidence.

## Evidence Boundary

No live SAP/BTP system is available or claimed. Behavioral evidence is unit,
fixture, static-registration, CLI parity, and in-process mock HTTP evidence
only. The mock `/sap/bc/cts_abapvcs/repository` routes are synthetic and do not
prove real SAP gCTS behavior or endpoint availability. The CLI has no direct
`repo get` command; existing parity uses `adt gcts config <rid> list --json` as
the nearest CLI repository-metadata evidence.

## Deliberately Deferred

Coarse `gcts`, mutating gCTS actions, `gcts_config_set`, `gcts_config_unset`,
generic `operation`/`parameters`, all other administration actions, CLI
commands, and live SAP/BTP validation remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial administration facade with exactly six
  typed read-only gCTS actions while preserving fine-grained gCTS tools.
- `write-safety`: binds the facade reads to exact existing read inventory
  identities and preserves fail-closed treatment for unknown or mutating gCTS
  action names.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, `adt-cli` parity tests,
  benchmark artifacts, generated MCP docs, and website docs. Existing
  `adt-fixtures` mock gCTS routes are reused.
- **Compatibility**: fine-grained gCTS tool registration and public behavior
  remain unchanged for inputs valid under their documented schemas.
