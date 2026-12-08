## Why

The MCP ergonomics benchmark projects `sap_transport/inspect_current`, but the
implemented transport facade slice currently stops at independent list,
inspect, objects, and metadata actions. Completing this read-only composite
action removes a common multi-call workflow while preserving the opt-in facade
boundary and the existing fine-grained CTS tools.

This change is intentionally narrow. It implements one deterministic composite
inspection action backed by existing typed CTS/system read contracts and
mock/fixture tests. It is not proof of live SAP/BTP behavior, not transport
search as a general facade capability, and not any mutating transport workflow.

## What Changes

- Implement `sap_transport` action `inspect_current` as the first action in the
  public enum: `inspect_current`, `list`, `inspect`, `objects`, `metadata`.
- Add reusable transport composition logic in `@abapify/adt-services` with no
  commander, process, console, or hidden global ADK initialization dependency.
- Resolve the default owner from the typed `core/http/systeminformation`
  contract `userName`; fail clearly when it is absent. Never silently use `*`
  as the implicit owner.
- Default selection to owner = current SAP user, `trfunction = K`, and
  `status = D`; allow narrow explicit owner/trfunction/status overrides,
  including an explicit wildcard only where the caller supplied it.
- Query the existing CTS FIND endpoint with owner and trfunction, normalize it
  with `normalizeTransportFindResponse`, apply deterministic exact/wildcard
  matching in SAP response order, and select the first match. Fail with a
  not-found error before header/object retrieval when there is no match.
- Compose one deterministic result containing effective selection inputs,
  selected transport number, match count, the exact header payload shape from
  `client.services.transports.get`, and the exact unfiltered objects payload
  shape used by the existing transport objects path.
- Extract/reuse transport object resolution shaping so CLI, MCP fine-grained
  tools, facade dispatch, and the composite action do not fork divergent
  object-output logic.
- Add CLI `adt cts tr inspect-current` with `--json` and human-readable output
  as a thin adapter over the shared service.
- Validate action-specific irrelevant fields, transport/maxResults/object
  filters, raw URI escape hatches, malformed owner/trfunction/status, and
  explicit `transport` before client resolution or SAP I/O.
- Classify `inspect_current` as read in the operation-class catalogue and exact
  write-safety inventory bindings. It performs only SAP read I/O.
- Update benchmark source/artifacts and generated MCP/website docs through
  their owning generators, truthfully marking this action implemented while
  mutating transport actions remain projection-only.

## Deliberately Deferred

`create_request_with_task`, `create_task`, `update`, `release`, delete,
reassign, task management, general filtered transport search, `sap_admin` or
`sap_manage`, write-facade changes, default MCP surface changes, and live
SAP/BTP validation remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the existing opt-in partial transport facade with one
  read-only deterministic composite action while preserving the default surface
  and fine-grained CTS tools.
- `write-safety`: adds exact source-backed read binding for the implemented
  composite facade action without changing mutation gates.

## Impact

- **Affected packages**: `adt-services`, `adt-cli`, `adt-mcp`,
  `adt-fixtures` only if fixture evidence requires it, focused service/MCP/CLI
  tests, benchmark artifacts, and generated documentation.
- **Out of scope**: mutating transport operations, general search facade
  actions, raw URI selectors, default MCP surface changes, live SAP/BTP
  validation, and removal or deprecation of fine-grained tools.
- **Compatibility**: default `full` mode remains unchanged. `sap_transport`
  remains advertised only in explicit `facade` or `both` mode. Existing
  `list`, `inspect`, `objects`, and `metadata` behavior and output shape must
  remain unchanged.
