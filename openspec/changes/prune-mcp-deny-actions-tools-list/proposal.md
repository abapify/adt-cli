# Prune denied MCP actions from tools/list

## Why

`denyActions` is now enforced before dispatch, but MCP discovery still advertises denied facade actions and denied fine-grained operations. Clients can therefore plan calls that the server will always reject with `WRITE_SAFETY_ACTION_DENIED`. Discovery should be a truthful projection of the static startup policy without weakening direct-call enforcement.

## What Changes

- Add a deterministic MCP discovery projection for statically resolved `denyActions` rules.
- Omit registered fine-grained tools denied by an operation-only exact rule from `tools/list` when those tools are part of the selected surface.
- Project dynamic-action tool `action` enums by removing exactly matched and action-prefix matched actions; omit the dynamic tool only when every otherwise advertised action is denied or an operation-only rule targets it.
- Apply the same generic dynamic-action projection to `gcts_config` and facade tools; do not special-case one operation.
- Compose the projection in both production compositions: non-destination `writeSafetyServer`/direct registration and destination/scoped mode with `installDestinationModeToolListProjection`.
- Keep direct calls authoritative: hidden tools/actions remain registered and still flow through write-safety enforcement, returning `WRITE_SAFETY_ACTION_DENIED` rather than relying on discovery or schema validation.
- Document the discovery boundary, static startup/embedding policy limitation, destination composition, and examples for read and lifecycle actions.

## Impact

- Affected specs: `write-safety`
- Affected code: `packages/adt-mcp` only; the existing shared deny parser/matcher in `packages/adt-services` is reused and no policy semantics move there.
- Affected docs: MCP operator/deployment documentation that currently says schemas are never pruned.
- No live SAP validation is performed or claimed.
- Explicit non-goals: CLI behavior, SAP object support, destination authorization semantics, scoped execution semantics, write-safety enforcement precedence, per-request dynamic policy pruning, hyperfocused mode, release/publish workflows, and hand-editing generated MCP tool pages/artifacts.
