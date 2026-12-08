## Context

`adt-mcp` already has reusable read/search/navigation/quality/activation
operation implementations and an opt-in surface mechanism. Source mutation
exists in the fine-grained `update_source` tool: it resolves an object URI,
uses the shared ADT lock service, optionally correlates a transport, optionally
runs the local lint gate, PUTs source, and releases the lock with best-effort
error cleanup. Its `editMethod` mode first reads current class/interface source,
validates object and method boundaries, replaces one method implementation, and
then uses the same write path.

The safety boundary is registration-order sensitive: destination admission,
write-safety evaluation, scoped execution, audit, and effective-transport
enforcement already wrap normal `server.tool` registration. The facade must use
that path rather than direct SDK registration or a special dispatch lane.

## Decisions

### Truthful source-write scope

Only behavior backed by current fine-grained `update_source` is implemented:

- `update_source` requires non-empty `objectName` and present `sourceCode`,
  accepts optional non-empty `objectType`, and delegates to the same implementation as fine-grained
  `update_source` action `update`.
- `edit_method` requires non-empty `objectName` and `methodName` plus present
  `sourceCode`, accepts optional non-empty `objectType`, and delegates to the same implementation as
  fine-grained `update_source` action `editMethod`.

No facade action is added for object creation, deletion, cloning, checkin,
transport management, lifecycle, raw URI writes, or REST writes. This is not
proof of live SAP behavior and does not replace or remove the fine-grained
`update_source` tool.

### Shared source-write operation

Source-write logic moves to a shared operation module analogous to
`activation-operations.ts` and `quality-operations.ts`. The fine-grained
handler becomes a thin adapter; facade handlers dispatch to the same function.
For valid inputs, output shape and error text of the fine-grained tool remain
unchanged. In particular, the success payload continues to expose the
fine-grained action values `update` and `editMethod` because that is the
current public behavior.

### Validation and public schema

The public facade schema exposes one exact zod enum for the two implemented
actions. Broad optional fields exist only because one public MCP schema covers
both actions; dispatch applies action-specific zod validation before
`resolveClient` or SAP I/O. `objectUri` and `objectUris` are explicit `never`
fields. `update_source` rejects `methodName` as irrelevant; `edit_method`
requires a non-empty `methodName`. Empty object names/types/method names are
rejected where those strings are invalid for the selected action. The shared
fine-grained schema is not weakened.

### Surface and authorization integration

`sap_write` is registered only for `facade` and `both` surfaces. Both actions
appear exactly once in `MCP_TOOL_SCOPE_CATALOGUE` as `write`, in
`INVENTORY_ACTION_ARGS`, in destination-mode raw URI rejection metadata, and in
exact write-safety bindings to `sap.repository.object.write`. Normal wrappers
remain authoritative. Scoped execution currently supports only read or selected
safe-execute resource envelopes; because these mutating source-write shapes are
outside that truthful envelope, scoped dispatch remains fail-closed rather than
weakening resource enforcement.

Write-safety invocation construction preserves exact direct object evidence:
the operation input carries object type/name and optional transport context.
Runtime-normalized type evaluation remains the same as fine-grained
`update_source`; no facade-only bypass or broader allowance is introduced.

### Benchmark representation

The implemented measurement remains the real registered `facade` surface. It
now truthfully includes `sap_write` as a partial, mutating, write-gated
implementation of only `update_source` and `edit_method`. The full projected
facade remains in the projection comparison because it is the target end-state
model. Create/delete/clone/checkin write actions remain projection-only.
Benchmark text and tests must not claim live SAP validation occurred or that
source writing is available in default read-only mode.

### CLI parity boundary

A real CLI source-write command exists (`adt source put`) for full-source
write behavior, and its `--method` mode is the corresponding method-scoped
edit behavior. Parity coverage may exercise those corresponding CLI behaviors
against the mock harness while invoking facade `update_source` and
`edit_method` through `toolSurface: 'both'`. No live SAP validation is
claimed.

## Risks / Trade-offs

- Source writes use SAP locks and transport correlation. The facade does not
  weaken effective-transport enforcement or lock cleanup; policy denial or SAP
  failure must still avoid stuck locks where the existing implementation
  already provides cleanup.
- `edit_method` performs its current-source read only after acquiring the SAP
  object lock, so the replacement is computed from the locked revision. That
  read is part of the write operation, not evidence that the facade is
  read-only. Method-scoped replacement preserves CRLF-style locked sources
  instead of rewriting the whole object to LF.
- Facade mode remains sparse and unsuitable as a lifecycle-capable server;
  lifecycle tools stay outside this slice.
