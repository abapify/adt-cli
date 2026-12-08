## Why

The canonical CLI transport creation command already creates a transport
request through the typed ADK `useraction=newrequest` endpoint with an initial
nested task owner. The opt-in `sap_transport` facade still models that truly
composite operation only as projection data. Implementing exactly
`create_request_with_task` closes that specific CLI↔MCP semantic gap without
implementing general transport management.

This is deliberately the second mutating transport facade action and the only
composite creation action in this slice. It reuses the ADK creation contract
through a new shared service. It does not implement update, release, delete,
reassign, object administration, `sap_admin`, or any default MCP surface
change. All behavioral evidence comes from mocks/fixtures and static
registration tests; no live SAP/BTP validation is claimed.

## What Changes

- Extend the public implemented `sap_transport` action enum to exactly
  `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
  `create_request_with_task` in that order.
- Add a shared `createRequestWithTask` transport composite service in
  `@abapify/adt-services` that delegates to `AdkTransportRequest.create`, inspects the reloaded
  model returned by ADK without an extra post-mutation GET, and verifies that
  an initial task with exact SAP-reported modifiable status `D` exists. When owner is explicit, it verifies that task owner.
- Refactor canonical CLI `adt cts tr create` to use that shared service while
  preserving its JSON shape and user-facing stream behavior. Add optional
  explicit `--owner` for deterministic CLI↔MCP parity; omitted owner preserves
  ADK current-user semantics.
- Implement `sap_transport/create_request_with_task` with required
  `description`; optional `type` limited to `K|W`; optional `target`,
  `project`, and `owner`. Validation runs before client resolution or SAP I/O.
  Server-generated `transport` input is rejected, as are raw URI selectors,
  read filters, create-task fields, update/release/delete/reassign-shaped
  fields, and other irrelevant input.
- Return exactly the canonical CLI JSON payload shape: top-level `transport`,
  `description`, `type`, `target`, `owner`, `status`, and `tasks` entries with
  `number`/`owner`; no facade-specific fields.
- Classify the action as `write` in the MCP operation-class catalogue. Bind it
  in the write-safety inventory to both existing identities
  `sap.transport.request.create` and `sap.transport.task.create`, because the
  typed creation truthfully performs both mutations. Correctly add the CLI
  canonical creation binding to the task identity as well. Do not bind
  fine-grained MCP `cts_create_transport` to task creation because its current
  implementation uses the separate non-useraction create endpoint and does not
  prove initial-task creation behavior.
- Preserve the server-generated transport policy-evidence boundary: before
  dispatch there is no truthful generated transport number, object, or package
  evidence. Invocation construction must not fabricate any of these. Positive
  transport scope restrictions fail closed because required transport context
  is missing rather than pretending the server-generated transport is known.
- Update benchmark source truthfully: `create_request_with_task` is implemented
  while update/release/delete/reassign remain projection-only. Regenerate
  benchmark artifacts and MCP/website docs through owning generators.

## Context

`AdkTransportRequest.create` already POSTs the typed
`transportrequests.useraction.create` contract with `useraction=newrequest` and
a nested initial `tm:task` owner. When owner is omitted ADK resolves the
current SAP user first. Therefore the existing CLI command named only `create`
is semantically the canonical composite creation surface even though its CLI
name does not say `with_task`.

The fine-grained MCP `cts_create_transport` is different: it posts the older
transport create body through `client.adt.cts.transportrequests.create` and
returns a compact status payload. It does not use the ADK useraction composite
or verify an initial task. This slice must not silently rewrite that
fine-grained tool or bind it to task creation.

The write-safety inventory currently has one canonical request-creation
identity and one canonical task-creation identity. The composite action spans
both. The correct representation is dual binding to existing identities, not a
third duplicate composite identity.

## Decisions

### Exact action boundary

The implemented public action enum is exactly `inspect_current`, `list`,
`inspect`, `objects`, `metadata`, `create_task`, `create_request_with_task` in
that order. `update`, `release`, delete, reassign, and every other transport
mutation remain projection-only and are not accepted by the implemented
facade.

### Shared service and output compatibility

`@abapify/adt-services` owns the composite behavior in a transport-agnostic
service: no commander, process control, interactive prompts, or console use.
It delegates creation to `AdkTransportRequest.create` rather than copying
schema, contract, XML, or ADK logic. Because ADK creation already returns a
reloaded model, the service inspects that returned model without an extra
post-mutation GET. It verifies at least one initial task whose exact
SAP-reported status is `D`—rather than trusting ADK's compatibility fallback
for absent status—and when an owner was explicitly supplied verifies that a
modifiable initial task belongs to that owner. It returns exactly the pre-existing CLI JSON shape. CLI output
continues to use the same field order and values; `status` remains the
existing human-readable `statusText` value, and `type` remains the existing
CLI/ADK model value for compatibility even though creation input `type` uses
`K|W` semantics.

### Owner semantics

Explicit owner input is validated before resolution using the shared owner
predicate: dotted names such as `JOHN.DOE` remain valid; wildcard, whitespace,
commas, path/query/fragment syntax, percent encoding, leading/trailing or
consecutive dots, blank, and overlong values are rejected. CLI `--owner` is
optional and exists for deterministic parity. If owner is omitted, ADK's
existing current-user behavior is preserved rather than inventing a facade
owner. The mock can prove omitted-owner behavior only to the extent its typed
metadata fixture exposes the current user.

### Strict action validation before resolution

`description` is required and must not be blank or whitespace-padded. `type`
is optional and limited to `K` or `W`. `target`, `project`, and `owner` are
optional. Blank target/project are rejected. `transport` is server-generated
and is rejected for this action. No additional XML-text validation is imposed
on description beyond blank/whitespace safety because the existing schema and
service own serialization concerns.

The broad facade union schema remains action-validated. For
`create_request_with_task`, action-specific payload fields are exactly
`description`, `type`, `target`, `project`, and optional `owner` plus
connection/session fields. Every other mutation-shaped, read-filter,
task-create, raw URI, or unknown field is rejected before execution. Raw
`objectUri`/`objectUris`/`transportUri` remain retired escape hatches.

### Write-safety evidence and admission

The operation class is `write`. Inventory bindings are dual and exact:
`sap.transport.request.create` and `sap.transport.task.create` both include
MCP `sap_transport` action `create_request_with_task`. Because canonical CLI
creation also sends the nested task owner, CLI `cts tr create` is truthfully
bound to both identities too. The fine-grained MCP `cts_create_transport`
binding remains only on `sap.transport.request.create` unless future source
evidence proves it creates a task.

Pre-dispatch invocation evidence omits transport, object, and package context
for this action. That is not missing implementation detail; it is the truthful
server-generated transport boundary. Default read-only posture denies before
client resolution. General write plus transport-mutation enablement can admit
only through the central evaluator. A positive transport allowlist fails
closed with missing required transport context for request creation and must
not be bypassed by generated-after-dispatch knowledge.

### Testing and documentation evidence

Tests use the in-process mock/fixture harness only. Canonical parity means
`adt cts tr create -d <description> --owner <owner> --no-interactive --json`
and `sap_transport/create_request_with_task` produce the same JSON payload
when each starts from equivalent reset mock state. Mock XML is fixture
evidence, not live SAP/BTP validation.

Benchmark source and generated artifacts are updated only through the owning
benchmark generator. MCP reference and website documentation are updated
through owning docs generators. Documentation must state the dual mutation
binding, server-generated transport evidence boundary, owner omission
semantics, output compatibility shape, and mock-only evidence.

## Risks / Trade-offs

- The fixture server must represent SAP's initial nested task in the created
  request read-back. This is necessary to test verification but remains mock
  evidence only.
- Dual inventory binding makes lookup tests assert all exact matches rather
  than relying on first-match lookup alone. The evaluator still applies one
  matched entry at a time, but both identities are truthful inventory evidence
  and share the same transport-mutation risk gate.
- Strict action validation is intentionally narrower than the broad union
  schema. Unknown future fields are rejected until explicitly mapped, which is
  safer for a mutation than silently accepting them.
- Positive transport scope restrictions cannot be meaningfully satisfied
  before the server generates a transport number. They fail closed rather than
  fabricating post hoc evidence.
