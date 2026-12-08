## Context

`sap_transport` is an opt-in partial facade whose current actions are reads.
The repository already has a canonical mutation implementation:
`CtsTransportLifecycleService.createTask`, used by the CLI command and the
fine-grained `cts_create_task` MCP tool. The write-safety inventory already
assigns that mutation the canonical identity `sap.transport.task.create`.

This slice intentionally crosses the facade read/write boundary once. It must
prove the complete pattern—validation ordering, operation classification,
inventory binding, policy evidence, denial/admission, and CLI↔MCP parity—
without widening into general transport management.

## Decisions

### Exact action boundary

The public implemented action enum is exactly `inspect_current`, `list`,
`inspect`, `objects`, `metadata`, `create_task` in that order. This is the
first mutating transport facade action. Composite `create_request_with_task`
plus `update`, `release`, delete, and reassign remain projection-only and are
not accepted by the implemented facade.

### Thin shared operation wrapper

The facade action performs only action-specific validation, resolves the
normal MCP client through the existing operation wrapper machinery, and calls
`new CtsTransportLifecycleService(client).createTask({ transport, owner })`.
Task creation, normalization, verification, ADK access, and error behavior stay
inside the service. The wrapper returns exactly `{ status, transport, task,
owner }` as produced by the service. The fine-grained MCP tool may reuse the
same thin wrapper to avoid divergent adapter logic, but its public behavior
must remain unchanged.

### Input validation before resolution

`transport` is required and uses the existing path-safe transport validation
style: no whitespace trimming, path segments, query/fragment syntax, percent
encoding, or other unsafe transport selector forms. `owner` is required and
uses the shared owner-token predicate introduced for `inspect_current` rather
than copying its rules. The predicate allows dotted SAP user names such as
`JOHN.DOE` while rejecting leading/trailing/consecutive dots, overlong values,
wildcards, whitespace, commas, path/query/fragment syntax, and percent
encoding. Validation occurs before client resolution or SAP I/O.

The facade remains a broad union surface, so action-specific validation is
authoritative. For `create_task`, the only action-specific payload fields are
`transport` and `owner`; connection/session fields remain connection evidence,
not mutation payload. Object filters, list/search filters, inspect-current
filters, transport create/update-shaped fields, raw URI escape hatches, and
other non-create_task payload fields are irrelevant and rejected before
execution.

The facade uses the SDK `registerTool` object-schema path with a strict
object so unknown keys outside the broad union surface are rejected by schema
validation before dispatch instead of being silently stripped by the legacy
`server.tool` raw-shape path. Action-specific validation remains authoritative
for union keys that are valid for one action but irrelevant to another.
Destination mode keeps its strict canonical projected schema, and both
write-safety and destination registration wrappers cover `registerTool`
exactly as they cover legacy `server.tool` registration.

### Write-safety evidence and admission

`create_task` is classified as `write` in the operation-class catalogue. The
inventory entry remains exactly `sap.transport.task.create`; the facade gains
an additional exact surface/action binding to that same entry rather than a
new identity. The fine-grained `cts_create_task` MCP tool and CLI `cts tr task
create` remain bound to the same entry.

Invocation construction preserves the caller-supplied exact `transport` string
as pre-dispatch policy evidence for `create_task`. It does not trim, normalize,
or fabricate object/package evidence. Unlike `inspect_current`, which consumes
no explicit transport before execution, `create_task` depends on the caller's
transport selector and therefore must carry it into scope evaluation. Existing
read-action transport evidence behavior is preserved.

Default read-only posture denies `sap_transport/create_task` before client
resolution. Admission requires the existing central evaluator semantics:
read-only mode disabled, general write opt-in enabled, transport mutation
enabled, and any configured transport scopes satisfied. Unknown or
projection-only mutating actions such as `release` remain unknown/denied; they
are not accidentally implemented by this slice.

### Testing and documentation evidence

Tests use the existing in-process mock/fixture harness. Canonical parity means
`adt cts tr task create DEVK900001 NEWOWNER --json` and
`sap_transport/create_task` produce the same JSON payload when each starts
from the same reset mock state. This is not live SAP/BTP validation.

Benchmark source text and generated artifacts are updated only through the
owning benchmark generator. MCP reference and website documentation are updated
through owning docs generators. Documentation must state clearly that
`create_task` is implemented and write-gated, default read-only denial remains,
exact transport evidence is required, and composite/other mutating transport
actions remain projection-only.

## Risks / Trade-offs

- Adding one write action makes transport facade schema and destination action
  projections mixed-class; tests must distinguish implemented public enum order
  from authority-filtered projections.
- Strict create-task payload validation is intentionally narrower than the
  broad union schema. This may reject unknown future fields until explicitly
  mapped, which is preferable to silently accepting mutation-adjacent input.
- Mock state is stateful across CLI and MCP creation. Parity tests must reset
  fixtures between equivalent invocations and must not claim live SAP proof.
