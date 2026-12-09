## Why

The opt-in `sap_admin` facade is intentionally partial and currently exposes
only session lifecycle control plus system-info/discovery reads. Fine-grained
production MCP tools already implement read-only Fiori Launchpad (FLP) catalog,
group/page, tile-list, and tile-read behavior through the Page Builder OData
service. Product parity requires these exact read operations to be available
through the administration facade without introducing a coarse generic
`flp`/`operation`/`parameters` dispatch surface.

This slice adds exactly four typed actions — `flp_list_catalogs`,
`flp_list_groups`, `flp_list_tiles`, and `flp_get_tile` — as aliases over one
shared MCP operation implementation used by the existing fine-grained tools.
All evidence is unit, fixture, and in-process mock HTTP evidence only; no live
SAP or BTP validation is claimed.

## What Changes

- Extend the implemented `sap_admin` action enum to exactly `connect`,
  `disconnect`, `system_info`, `discovery`, `flp_list_catalogs`,
  `flp_list_groups`, `flp_list_tiles`, `flp_get_tile` in that order.
- Extract the existing fine-grained FLP operation behavior into shared MCP
  operation helpers. Fine-grained `list_flp_catalogs`, `list_flp_groups`,
  `list_flp_tiles`, and `get_flp_tile` remain registered production tools and
  become thin adapters with unchanged behavior.
- Implement the four facade actions with explicit static dispatch only. There
  is no coarse `flp` action and no generic `operation`/`parameters` dispatcher.
- Validate action-specific inputs before client resolution or SAP I/O:
  catalog/group listing accepts connection/session routing fields only;
  tile listing additionally accepts optional non-empty `catalogId`; tile read
  requires non-empty `tileId`. Unknown, irrelevant, cross-action, and raw URI
  fields are rejected rather than stripped.
- Document facade-only validation hardening: facade `flp_list_tiles` rejects
  an empty-string `catalogId` instead of reproducing the fine-grained truthy
  check's implicit broad query, and facade `flp_get_tile` requires non-empty
  `tileId` before execution.
- Preserve exact endpoint selection, normalization, success JSON, and FLP
  error-prefix behavior for inputs valid under the facade contract.
- Classify exactly these four facade actions as reads and bind them to exact
  read/none write-safety inventory controls. `connect`/`disconnect` retain
  their existing transport-control local-state inventory and carveout;
  unknown or unimplemented administration actions still fail closed.
- Update benchmark projection language and artifacts so the former coarse
  projection-only `flp` action is replaced by exact typed FLP actions. `gcts`,
  `rfc`, `certificates`, and generic `operation`/`parameters` remain
  projection-only.
- Document the CLI boundary truthfully: these facade actions are MCP read-only
  ancillary administration surfaces and this slice creates no CLI command.
  Exact canonical CLI commands already exist (`adt flp list-catalogs`,
  `list-groups`, `list-tiles`, and `get-tile`); existing mock parity covers
  those CLI commands against the fine-grained MCP tools, and facade equality
  evidence makes the facade parity transitive rather than introducing a new
  CLI surface.

## Deliberately Deferred

`gcts`, `rfc`, certificate administration, every other administration action,
coarse `flp` dispatch, generic `operation`/`parameters`, FLP writes, CLI
commands, default MCP surface changes, and live SAP/BTP validation remain out
of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial administration facade with exactly
  four typed read-only FLP actions while preserving all fine-grained FLP tools
  and the existing session/system/discovery behavior.
- `write-safety`: records exact read/none bindings for the four facade FLP
  actions without weakening the transport-control inventory treatment of
  session connect/disconnect or fail-closed unknown behavior.

## Impact

- **Affected packages**: `adt-mcp` shared FLP operations, facade registration,
  validation, scope catalogue, tests, benchmark source/artifacts, README;
  `adt-services` write-safety inventory; generated MCP reference docs and
  website overview. Existing `adt-fixtures` mock FLP routes are reused without
  behavioral changes.
- **Out of scope**: FLP mutations, ancillary administration beyond the four
  typed reads, generic dispatch, CLI commands, and live system validation.
- **Compatibility**: fine-grained FLP tool registration, endpoint selection,
  normalization, success payloads, and compatibility error prefixes remain
  unchanged for valid inputs. Existing `connect`, `disconnect`, `system_info`,
  and `discovery` facade behavior remains unchanged.
