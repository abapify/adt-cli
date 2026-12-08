## Context

`adt-mcp` already has reusable read/search operation implementations and an
opt-in surface mechanism. Navigation behavior exists in four fine-grained
surfaces: `find_definition`, `find_references`, `get_callers_of` /
`get_callees_of`, and `get_type_hierarchy`. Their implementations are close to
one another but currently embedded in registration handlers.

The safety boundary is registration-order sensitive: destination admission,
write-safety evaluation, scoped execution, audit, and effective-transport
enforcement already wrap normal `server.tool` registration. The facade must use
that path rather than direct SDK registration or a special dispatch lane.

## Decisions

### Truthful navigation scope

Only behavior backed by current fine-grained tools is implemented:

- `definition` delegates to `find_definition` behavior. Parent input remains a
  hint only; when present the implementation returns the parent object URI and
  the explicit nested-symbol limitation note.
- `references` delegates to `find_references` behavior.
- `callers` and `callees` delegate to the corresponding call-hierarchy tools.
- `type_hierarchy` delegates to `get_type_hierarchy` behavior.
- `impact` is a deterministic sequential client-side composition of references
  followed by callers over one resolved target client. Its output labels the
  composition as non-native, bounded, direct evidence rather than a SAP
  endpoint or complete transitive closure. Both component payloads are the
  exact operation payloads produced by the shared implementations; component
  failure is returned as an error rather than silently partially applied.

No proprietary `/sap/bc/adt/navigation/target` body is invented.

### Shared navigation operations

Navigation logic moves to a shared operation module analogous to
`read-operations.ts`. Fine-grained handlers become thin adapters; facade
handlers dispatch to the same functions. For valid inputs, output shape and
error text of the fine-grained tools remain unchanged; invalid result bounds
are now rejected before client resolution rather than forwarded to SAP.

### Validation and public schema

The public facade schema exposes one exact zod enum for the six implemented
actions. Broad optional fields exist only because one public MCP schema covers
all actions; dispatch applies action-specific zod validation before
`resolveClient` or SAP I/O. `objectUri` and `objectUris` are explicit `never`
fields. `maxResults` is an integer bounded to 1..1000 for references, callers,
callees, and impact. `type_hierarchy` rejects `maxResults` because the
hierarchy response has no bounded result-list semantics. Parent fields are
optional hints and honestly documented. `includeSubTypes` is optional and only
meaningful for `type_hierarchy`. The shared reference and call-hierarchy
operations also reject non-positive or non-integer limits defensively so an
invalid value is never forwarded to SAP.

### Surface and authorization integration

`sap_navigate` is registered only for `facade` and `both` surfaces. Every
action appears exactly once in `MCP_TOOL_SCOPE_CATALOGUE` as `read`, in
`INVENTORY_ACTION_ARGS`, in destination-mode raw URI rejection metadata, and in
write-safety baseline bindings. Normal wrappers remain authoritative.

### Benchmark representation

The benchmark schema is generalized from the initial read/search-only artifact
to an implemented partial facade artifact. The implemented measurement remains
the real registered `facade` surface. The full projected facade remains in the
projection comparison because it is the target end-state model, but narrative
and machine-readable boundaries no longer claim `sap_navigate` is
unimplemented. Only write, activation, quality, transport, and administration
remain projection-only facade tools.

### CLI parity boundary

CLI commands exist for definition, where-used/references, callers, and callees.
The parity suite compares those CLI behaviors with both the existing
fine-grained MCP tools and corresponding facade actions where invariants align.
No parity is invented for `impact` or `type_hierarchy` because there is no real
corresponding CLI behavior in this repository.

## Risks / Trade-offs

- `impact` is useful only because it is explicitly labeled as a bounded
  client-side composite. It must never be read as proof of complete impact or a
  native SAP endpoint.
- Facade mode remains sparse and unsuitable as a lifecycle-capable server;
  lifecycle tools stay outside this slice.
- Renaming the benchmark artifact section is a schema-visible change, but it is
  more truthful than retaining a read/search-only name for a facade that now
  includes navigation. The schema version records that break.
