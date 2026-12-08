## Context

`inspect_current` is a composite read workflow, not a new SAP endpoint. The
existing building blocks are the typed systeminformation contract, the CTS
FIND contract plus `normalizeTransportFindResponse`,
`client.services.transports.get`, and ADK `resolveTransportObjects`. The MCP
facade and CLI already share transport read behavior partially, but object
resolution shaping is still adapter-side. This change moves the reusable
composition and object payload shaping into `@abapify/adt-services` so CLI and
MCP consume the same implementation.

The action is safety-sensitive because it chooses a transport implicitly. It
therefore must derive the default owner only from typed SAP session evidence,
validate caller input before client resolution, and avoid raw URI escape
hatches or explicit transport selectors that would duplicate `inspect`.

## Decisions

### Deterministic selection semantics

The effective selection has exactly three filters: `owner`, `trfunction`, and
`status`. Defaults are current typed SAP `userName`, `K`, and `D`. Explicit
overrides are normalized to uppercase for deterministic output. Exact owner,
trfunction, and status values are narrow single tokens; `*` is accepted only
as an explicit override and never manufactured as the implicit owner. Owner
names may contain single dots between alphanumeric/underscore/hyphen segments
because SAP user names commonly use dotted forms; leading/trailing/consecutive
dots remain invalid. Values containing whitespace, commas, wildcard fragments,
path/query/fragment or percent-encoding characters are rejected before client
resolution.

The service calls FIND with the effective owner and trfunction because those
are the only server-supported filters. It then normalizes the response and
applies all three effective filters client-side in the original SAP response
order. This client-side verification keeps behavior truthful even for mocks or
servers that return more rows than requested. `matchCount` is the count of
rows matching all effective filters before selection. The selected transport
is the first matching row's `TRKORR`; no sorting or heuristic reordering is
performed. Zero matches throws a clear not-found error before any GET/object
lookup.

### Shared composite result

The service returns one structured object with stable top-level keys:

- `selection`: effective `owner`, `trfunction`, `status`, and `ownerSource`
  (`current_user` or `explicit`);
- `matchCount`: number of matching FIND rows;
- `transport`: selected transport number;
- `header`: the exact object returned by `client.services.transports.get` for
  the selected number;
- `objects`: the exact payload shape produced by the shared unfiltered
  transport objects read path (`transports`, wildcard `filter`, `objects`).

The service constructs an explicit ADK context `{ client }` and passes it to
`resolveTransportObjects`; it does not call `initializeAdk` or depend on hidden
global state. No lock store/service is needed because the operation performs
only reads.

### Shared object payload shaping

Transport object resolution shaping moves into `adt-services` as a reusable
read service. The existing CLI `cts tr objects`, MCP `cts_transport_objects`,
facade `objects`, and composite `inspect_current` all use it. This is a
refactor, not a behavior change: selector parsing, merged transports,
first-win deduplication, source transport mapping, wildcard filter echo, and
success output shape remain unchanged for existing surfaces.

### CLI and MCP adapters

`adt cts tr inspect-current` is a thin Commander adapter. It accepts optional
`--owner`, `--trfunction`, and `--status`, resolves the shared CLI client,
calls the service, emits only the composite JSON payload to stdout for
`--json`, and keeps diagnostics/progress on stderr or human output deliberate.
Human-readable output remains secondary to the deterministic JSON contract.

`sap_transport/inspect_current` is a thin MCP adapter over the same service
after existing connection/client resolution. Public enum order is exactly
`inspect_current`, `list`, `inspect`, `objects`, `metadata`. Action-specific
zod validation runs before `resolveClient`. `transport`, `maxResults`,
`objFunc`, `pgmid`, `type`, `alsoTransports`, and raw object/transport URI
fields are irrelevant to this action and rejected. Existing facade actions
remain unchanged.

### Validation and authorization integration

The broad public MCP schema remains a union surface, so action-specific zod
validation is authoritative. Owner/trfunction/status validation is shared at
the facade boundary and service boundary where practical. `inspect_current` is
classified `read` in the server-owned operation-class catalogue and exact
write-safety read inventory. Because its transport is discovered rather than
caller supplied, policy invocation construction must not fabricate transport
evidence before execution. Read-only admission remains truthful and mutation
gates are unchanged.

### Evidence and docs boundaries

All tests use mocks/fixtures or injected fake clients. Benchmark truth text
may say `inspect_current` is implemented as a read-only composite action, but
must continue to say mutating transport actions remain projection-only and no
live SAP/BTP validation is claimed. Generated benchmark and docs artifacts are
updated only through owning generators.

## Risks / Trade-offs

- Client-side post-filtering can differ from a server that already filtered
  rows, but it is deterministic and necessary to honor all three effective
  filters using the basic FIND endpoint.
- `matchCount` reflects normalized rows matching all effective filters in the
  FIND response, not necessarily every transport in the SAP system if the
  server caps or alters the response.
- An explicit owner wildcard is useful for power users but weakens the default
  current-user workflow. It is therefore distinguishable in `ownerSource` and
  never used implicitly.
