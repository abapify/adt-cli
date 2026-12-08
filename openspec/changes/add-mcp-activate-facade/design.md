## Context

`adt-mcp` already has reusable read/search/navigation/quality operation
implementations and an opt-in surface mechanism. Activation behavior exists in
two fine-grained tools: `activate_object` activates one object or an explicitly
supplied object array through the typed activation contract, and
`activate_package` first reads the package's inactive-object inventory and then
batch-activates those objects. Both operations mutate SAP repository state.

The safety boundary is registration-order sensitive: destination admission,
write-safety evaluation, scoped execution, audit, and effective-transport
enforcement already wrap normal `server.tool` registration. The facade must use
that path rather than direct SDK registration or a special dispatch lane.

## Decisions

### Truthful activation scope

Only behavior backed by current fine-grained tools is implemented:

- `object` requires `objectName` and `objectType` and delegates to the same
  object activation implementation as single-object `activate_object`.
- `objects` requires a non-empty `objects` array whose entries each require
  `objectName` and `objectType`; it delegates to the same batch activation
  implementation and payload as batch `activate_object`.
- `package` requires `packageName` and delegates to the same implementation as
  `activate_package`, including the explicit `no_inactive_objects` result.

No facade action is added for transports, lifecycle, raw URI activation, or
other write behavior. This is not proof of live SAP behavior and does not
replace or remove the fine-grained activation tools.

### Shared activation operations

Activation logic moves to a shared operation module analogous to
`read-operations.ts`, `navigation-operations.ts`, and
`quality-operations.ts`. Fine-grained handlers become thin adapters; facade
handlers dispatch to the same functions. For valid inputs, output shape and
error text of the fine-grained tools remain unchanged.

### Validation and public schema

The public facade schema exposes one exact zod enum for the three implemented
actions. Broad optional fields exist only because one public MCP schema covers
all actions; dispatch applies action-specific zod validation before
`resolveClient` or SAP I/O. `objectUri` and `objectUris` are explicit `never`
fields. `object` requires `objectName` and `objectType`; `objects` requires a
non-empty array of complete object descriptors; `package` requires
`packageName`. Irrelevant broad fields are not operation inputs; they are
ignored only because the single public schema is a union surface, while
required action-specific fields always fail closed first.

### Surface and authorization integration

`sap_activate` is registered only for `facade` and `both` surfaces. All three
actions appear exactly once in `MCP_TOOL_SCOPE_CATALOGUE` as `write`, in
`INVENTORY_ACTION_ARGS`, in destination-mode raw URI rejection metadata, and in
write-safety bindings whose risk class is activation and mutation kind is
activate. Normal wrappers remain authoritative. Scoped execution currently
supports only read or selected safe-execute resource envelopes; because these
mutating object/batch/package activation shapes are outside that truthful
envelope, scoped dispatch remains fail-closed rather than weakening resource
enforcement.

Write-safety invocation construction preserves exact object evidence:
single-object activation uses the direct object type/name, batch activation
expands every object for policy evaluation, and package activation carries the
package context while remaining fail-closed when object-type restrictions
cannot be evaluated before SAP reads the inactive-object inventory.

### Benchmark representation

The implemented measurement remains the real registered `facade` surface. It
now truthfully includes `sap_activate` as a partial, mutating, write-gated
implementation. The full projected facade remains in the projection comparison
because it is the target end-state model. Benchmark text and tests must not
claim live SAP validation occurred or that activation is available in default
read-only mode.

### CLI parity boundary

Real CLI activation commands exist for object and package activation. Parity
coverage may exercise those corresponding CLI behaviors against the mock
harness while invoking facade actions through `toolSurface: 'both'`. No parity
is invented for behavior with no CLI counterpart, and no live SAP validation is
claimed.

## Risks / Trade-offs

- Activation is intentionally separated from ordinary write behavior by the
  activation risk gate; enabling writes alone is insufficient.
- Package activation discovers the exact inactive object set only through SAP
  I/O. Pre-dispatch object-type restrictions therefore remain fail-closed when
  exact object types are unknowable, matching the fine-grained tool boundary.
- Facade mode remains sparse and unsuitable as a lifecycle-capable server;
  lifecycle tools stay outside this slice.
