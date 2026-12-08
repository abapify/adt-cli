## Context

`adt-mcp` already has reusable read/search/navigation operation
implementations and an opt-in surface mechanism. Quality behavior exists in two
fine-grained surfaces: `check_syntax` performs SAP syntax checks through the
typed checkrun contract, and `lint_abap` performs local abaplint analysis. ATC
and AUnit also exist as fine-grained tools, but they are safe-execute rather
than ordinary read operations and carry destination/scoped execution grant
semantics that are deliberately not compressed into this slice.

The safety boundary is registration-order sensitive: destination admission,
write-safety evaluation, scoped execution, audit, and effective-transport
enforcement already wrap normal `server.tool` registration. The facade must use
that path rather than direct SDK registration or a special dispatch lane.

## Decisions

### Truthful quality scope

Only behavior backed by current fine-grained tools is implemented:

- `syntax_check` delegates to the same implementation as `check_syntax` and
  requires SAP I/O after validation and client resolution.
- `lint` delegates to the same implementation as the `lint` action of
  `lint_abap` and remains entirely local. It never resolves an MCP/SAP client
  and never performs SAP I/O.

No facade action is added for ATC, AUnit, lint fixing, or rule listing.
`atc_run` and `unit_tests` remain fine-grained safe-execute operations until a
separate design proves how facade dispatch preserves signed scoped execution
grants, exact resource keys, cancellation, authorization consumption, and
terminal outcome reporting.

### Shared quality operations

Quality logic moves to a shared operation module analogous to
`read-operations.ts` and `navigation-operations.ts`. Fine-grained handlers
become thin adapters; facade handlers dispatch to the same functions. For valid
inputs, output shape and error text of the fine-grained tools remain unchanged.
The lint operation keeps support for the existing fine-grained actions inside
the shared implementation, while the facade validates and invokes only the
`lint` action.

### Validation and public schema

The public facade schema exposes one exact zod enum for the two implemented
actions. Broad optional fields exist only because one public MCP schema covers
all actions; dispatch applies action-specific zod validation before
`resolveClient` or SAP I/O. `objectUri` and `objectUris` are explicit `never`
fields. `syntax_check` requires `objectName`; `objectType` is only an optional
accelerator; `version` accepts `active`, `inactive`, or `new` and defaults to
`active` operationally. `lint` requires `source` and accepts only the local
filename context/preset/rule override inputs. Irrelevant broad fields are not
operation inputs; they are ignored only because the single public schema is a
union surface, while required action-specific fields always fail closed first.

### Surface and authorization integration

`sap_quality` is registered only for `facade` and `both` surfaces. Both actions
appear exactly once in `MCP_TOOL_SCOPE_CATALOGUE` as `read`, in
`INVENTORY_ACTION_ARGS`, in destination-mode raw URI rejection metadata, and in
write-safety baseline bindings. Normal wrappers remain authoritative. Local
lint is classified read/none because it performs no mutation and no SAP I/O;
classification does not create a scoped-grant bypass, and unsupported scoped
resource shapes remain fail-closed.

### Benchmark representation

The implemented measurement remains the real registered `facade` surface. It
now truthfully includes `sap_quality` as a partial quality implementation. The
full projected facade remains in the projection comparison because it is the
target end-state model. The complete projected `sap_quality` tool, especially
`atc_run` and `unit_tests`, remains projection-only. Benchmark text and tests
must not claim the quality facade is complete or that live SAP validation
occurred.

### CLI parity boundary

A CLI command exists for syntax checking, so CLI/MCP parity coverage may use
the real corresponding behavior. Local lint parity may be covered only where a
real CLI lint behavior exists. No parity is invented for behavior with no CLI
counterpart, and no parity is claimed for unimplemented facade ATC/AUnit
actions.

## Risks / Trade-offs

- Classifying local lint as read is truthful for write safety, but it must not
  be confused with authorization to execute arbitrary remote checks. The facade
  exposes only deterministic local linting.
- `syntax_check` is read-only from a repository mutation perspective but still
  performs SAP I/O. It remains subject to destination admission and client
  resolution.
- Facade mode remains sparse and unsuitable as a lifecycle-capable server;
  lifecycle tools stay outside this slice.
