## Context

`run_unit_tests` already contains the complete MCP AUnit behavior: typed
AUnit test-run contract use, object URI resolution, coverage measurement and
statement retrieval, JaCoCo/sonar-generic formatting, coverage warning
behavior, and safe-execute result limits. The quality facade was deliberately
partial because safe-execute grant semantics needed an explicit design.

The existing scoped execution credential already signs a safe-execute policy
whose operation identity is `run_unit_tests`. That operation identity is the
shared operation, not a transport-surface name. This slice uses that identity
for both `run_unit_tests` and facade `sap_quality`/`unit_tests`, while keeping
ATC under the distinct `atc_run` operation identity.

## Decisions

### Shared operation implementation

The AUnit handler body moves into a shared operation module. Fine-grained
`run_unit_tests` and facade `unit_tests` become adapters over the same
implementation. The shared implementation continues to call
`extractSafeExecutePolicy(..., 'run_unit_tests')` because that is the signed
operation identity. This is intentional: it prevents AUnit grants from being
confused with ATC grants and avoids a parallel policy envelope.

### Exact facade input contract

The public action enum becomes exactly `syntax_check`, `lint`, `unit_tests`.
The action-specific facade schema for `unit_tests` requires non-empty
`objectName` and accepts only the fine-grained optional fields `objectType`,
`withCoverage`, `coverage`, and `coverageFormat` plus connection/session
fields. Validation runs before client resolution or SAP I/O. `objectUri` and
`objectUris` remain explicit `never` fields. Facade-only broad fields are not
accepted as behavior-changing inputs; irrelevant union fields are rejected
before client resolution.

### Scoped execution

The scope catalogue classifies `sap_quality` action `unit_tests` as
`safe_execute`; `syntax_check` and `lint` remain `read`. Scoped resource
admission recognizes facade `unit_tests` only as the shared `run_unit_tests`
operation and delegates to the same canonical object-key/normalized-coverage
comparison used for fine-grained `run_unit_tests`. A mismatch in object,
missing object type evidence, coverage flags/format, operation identity,
signed tool surface, or read-scoped grant fails closed. Signed scoped policies
may name the `sap_quality` surface for a `run_unit_tests` operation grant;
they may not use an ATC policy for that surface.

### Write safety and audit

The existing external execution inventory operation
`sap.execution.unit_tests` gains an exact additional MCP surface binding for
`sap_quality` action `unit_tests`. The existing fine-grained binding remains.
Invocation construction already carries mixed-action evidence through the
`action` field; tests prove audit/policy evaluation sees that evidence.

### Benchmark and docs truthfulness

Benchmark text now says the implemented quality facade slice includes
`unit_tests`; ATC and the complete quality facade remain projection-only.
Generated artifacts are produced only by their owning generators. No document
or test claims live SAP/BTP validation because no live credentials exist.

## Risks / Trade-offs

- Using one safe-execute operation identity across two MCP surfaces requires
  exact signed tool-surface matching so a facade grant cannot dispatch the
  fine-grained tool unless that surface is also signed. The credential format
  continues to admit exactly one safe-execute tool surface per grant.
- Coverage flags remain aliases for compatibility. Disagreement is an error;
  normalization is centralized and reused for both behavior and grants.
