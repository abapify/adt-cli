# Design

## Shared mutation boundary

`CtsTransportLifecycleService.delete` is the smallest shared behavior that can
truthfully unify the three delivery surfaces. It accepts the transport string,
trims and uppercases it with the same normalization helper used by adjacent
transport lifecycle mutations, rejects an empty normalized identifier, and
delegates to `client.services.transports.delete(normalized)`. That client
service is already the typed-contract path to
`DELETE /sap/bc/adt/cts/transportrequests/{transport}`.

The shared service deliberately does not load the transport model and does not
acquire a lock. Existing source shows both ADK `AdkTransportRequest.delete()`
and the client transport service delegate directly to the typed DELETE
contract without lock semantics. Adding a model read or lock/unlock pair would
invent SAP behavior and expand the slice. The normalized input is therefore
the truthful transport value available to the result; no model-confirmed value
exists on this path.

## Surface output compatibility

The shared result is exactly `{status:'deleted', transport}` and is exposed by
fine-grained MCP and the facade. Canonical CLI JSON intentionally remains
`{deleted: transport, success: true}` because that output is already public
and changing it would be breaking. The CLI still delegates the mutation itself
to the shared service; only parsing, warning details, confirmation, progress,
and compatibility rendering remain in the command.

## Facade validation and dispatch

Facade delete uses the existing path-safe transport schema and explicit static
`switch` dispatch. The action-specific schema accepts only `transport` as
payload input. Declared union fields for read/list/create/update/release/
reassign behavior are irrelevant for delete and are rejected before client
resolution. Raw URI escape hatches and unknown non-union fields are rejected
before client resolution through the normal strict facade schema/validation
path. Validation is independent of destination and write-safety admission and
does not perform SAP I/O.

## Write safety and scopes

`delete` is write-class in the operation catalogue and binds only to the
pre-existing inventory identity `sap.transport.request.delete`. That identity
already carries `destructive_delete` risk and transport required-input
relevance. No duplicate identity is introduced. Invocation construction uses
the existing generic `transport` evidence without normalization, preserving
the exact caller-supplied value for pre-dispatch scope evaluation. Normal
policy ordering therefore applies: read-only denial first, explicit transport
denies, general writes, the destructive-delete gate, then positive scopes.
Transport-mutation enablement is not added as a second prerequisite; that
would tighten pre-existing fine-grained and CLI policy behavior beyond this
slice. Positive/negative scope behavior matches fine-grained
`cts_delete_transport` because both surfaces expose the same exact transport
evidence and inventory identity. Scoped execution remains fail-closed when a
signed envelope cannot truthfully represent this destructive write operation.

## Mock evidence

The mock server already logs chronological requests. The DELETE route becomes
stateful rather than a bare unconditional 204: deletion of a known request,
created request, or task removes/marks that fixture transport absent for
subsequent reads, while unknown transports fail. Tests assert both the exact
DELETE request path and read-back absence after reset-scoped deletion. This is
faithful fixture behavior only, not live SAP validation.
