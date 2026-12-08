## Context

`adt-mcp` already has reusable read/search/navigation/quality/activation/write
operation implementations and an opt-in surface mechanism. Transport
inspection exists in four fine-grained read tools: `cts_list_transports`,
`cts_get_transport`, `cts_transport_objects`, and `cts_transport_metadata`.
`cts_search_transports` is a separate filtered search behavior and is not part
of this facade slice.

The safety boundary is registration-order sensitive: destination admission,
write-safety evaluation, scoped execution, audit, and effective enforcement
already wrap normal `server.tool` registration. The facade must use that path
rather than direct SDK registration or a special dispatch lane.

## Decisions

### Truthful read-only transport scope

Only behavior backed by current fine-grained tools is implemented:

- `list` delegates to the exact `cts_list_transports` implementation and does
  not become filtered transport search.
- `inspect` requires `transport` and delegates to `cts_get_transport`.
- `objects` requires `transport` and delegates to `cts_transport_objects`,
  including selector parsing, merged transports, source transport mapping, and
  filter echo.
- `metadata` requires `transport` and delegates to typed
  `cts_transport_metadata`.

No facade action is added for `inspect_current`, create/update/release/delete,
tasks, raw URI selectors, or owner/status/trfunction filtered search. This is
not proof of live SAP behavior and does not replace or remove fine-grained CTS
tools.

### Shared transport operations

Transport logic moves to a shared operation module analogous to the existing
facade operation modules. Fine-grained handlers become thin adapters; facade
handlers dispatch to the same functions. For valid inputs, output shape and
error text of the fine-grained tools remain unchanged. A comma- or
whitespace-only object selector such as `type: ', '` is treated as absent on
both surfaces; the fine-grained tool then returns unfiltered objects with the
corresponding wildcard filter echo instead of an empty active filter.

### Validation and public schema

The public facade schema exposes one exact zod enum for the four implemented
actions. Broad optional fields exist only because one public MCP schema covers
all actions; dispatch applies action-specific zod validation before
`resolveClient` or SAP I/O. `transport` is required and non-empty for
`inspect`, `objects`, and `metadata`, and rejected as irrelevant for `list`.
Transport selectors containing whitespace or URI/path-significant characters
are rejected rather than silently trimmed or encoded so the dispatched input
cannot diverge from policy evidence or escape the transport endpoint path. `owner`,
`status`, and `trfunction` are visible only to make their rejection explicit
in this slice. Raw object and transport URI escape hatches are explicitly
rejected. Irrelevant broad fields fail closed rather than being silently
ignored.

### Surface and authorization integration

`sap_transport` is registered only for `facade` and `both` surfaces. All four
actions appear exactly once in `MCP_TOOL_SCOPE_CATALOGUE` as `read`, in
`INVENTORY_ACTION_ARGS`, and in source-backed write-safety read bindings.
Normal wrappers remain authoritative. Scoped execution currently supports only
object-granular read envelopes and selected safe-execute envelopes; because
transport inventory shapes are outside that truthful envelope, scoped dispatch
remains fail-closed rather than weakening resource enforcement.

Write-safety invocation construction preserves exact transport evidence only
when consumed. `inspect`, `objects`, and `metadata` carry direct transport
input; `list` carries no inferred transport context. Because the actions are
reads, the default read-only posture permits them without weakening mutation
gates.

### Benchmark representation

The implemented measurement remains the real registered `facade` surface. It
now truthfully includes `sap_transport` as a partial read-only implementation.
The full projected facade remains in the projection comparison because it is
the target end-state model. Benchmark text and tests must not claim live SAP
validation occurred, and `inspect_current` plus all mutating or task-management
transport actions remain projection-only.

### CLI parity boundary

Real CLI transport commands exist for list, get/inspect, objects, and metadata.
Parity coverage may exercise those corresponding CLI behaviors against the mock
harness while invoking facade actions through `toolSurface: 'both'`. No parity
is invented for behavior with no CLI counterpart, and no live SAP validation is
claimed.

## Risks / Trade-offs

- `objects` can expand tasks and merged transports only through SAP reads. The
  facade preserves the fine-grained behavior exactly rather than pretending a
  pre-dispatch scoped transport envelope exists.
- Facade mode remains sparse and unsuitable as a lifecycle-capable server;
  lifecycle tools stay outside this slice.
- Filtered transport search remains available only through fine-grained
  `cts_search_transports`; this avoids silently changing list semantics.
