## Context

This implementation references the approved centralized audit pipeline design
and phase 4 of the hosted operator control-plane design. It implements only
local machine-checkable/runtime-reference evidence in `packages/adt-services`.
It is not a central service or production audit deployment.

## Decisions

### 1. One envelope lineage

The implemented envelope is `centralized-audit-envelope/v1`. The phase-1
control-plane audit-export contract already enforces that lineage. The older
centralized-design draft name `write-safety-audit-envelope/v1` is therefore not
implemented; it is superseded design text. Unknown envelope or payload major
versions fail closed.

### 2. Envelope integrity model

`payloadDigest` is SHA-256 over the canonical UTF-8 serialization of the exact
payload. `eventDigest` is SHA-256 over the canonical envelope integrity
preimage: every envelope field except `eventDigest`. `previousEventDigest` is
the prior accepted envelope's `eventDigest` within one producer stream. Digest
calculation reuses the existing strict control-plane canonicalization helper,
so hostile object insertion order cannot alter canonical bytes.

Producer identity is structured: deployment id, optional deployment class and
environment class, optional node id, random/runtime-injected producer instance
id, stream id, optional runtime surface, and optional runtime version. Event IDs
come from trusted runtime generation or an injected trusted factory, never from
caller-controlled tool input.

Redelivery identity is the canonical digest of a versioned tuple containing
`(deploymentId, instanceId, streamId, producerSequence, eventId)`. Correlation
IDs are grouping metadata and never uniqueness keys. No total ordering is
claimed across streams or processes; producer timestamps are local clock
observations.

### 3. Sequence and capture failure semantics

A producer stream assigns sequence numbers synchronously before local capture.
Because construction/increment occurs without an intervening `await`, concurrent
async callers cannot interleave sequence assignment within one producer object.
A failed local capture consumes its sequence and is surfaced in returned health
evidence. The chain head advances only after accepted capture, so failed or
missing events never become hidden chain links. The next successfully captured
envelope chains to the prior captured envelope and carries bounded
`captureRecovery` metadata describing the missing sequence range without
fabricating the missing event contents. Reference collection accepts that exact
declared gap or rejects/quarantines sequence discontinuity loudly.

Control-plane audit capture is best-effort in this slice. It never changes a
write-safety or quota decision, never converts a deny to an allow, and never
weakens existing fail-closed local write-safety audit behavior. Runtime APIs
return explicit capture status/error evidence when an audit capture hook is
configured. Central export or collector failure does not retroactively
invalidate an already admitted mutation.

### 4. Payload families and minimization

Payload contracts are closed TypeScript shapes with runtime validators, bounded
strings/collections, exact keys, enum-constrained actions, digest/generation
correlation, and explicit evidence classes. They carry no raw tool input,
credentials, URLs, source code, SAP payload, bearer tokens, signing private
keys, or unverified principal claims. Principal correlation uses deployment-scoped
trusted snapshot digests/fingerprints rather than raw principal claims.

Runtime-emitted families in this slice are bundle lifecycle, quota accounting,
dynamic pruning, and deployment validation. Role assignment and operator
administration are implemented as contracts plus explicit unwired evidence
helpers only because no real administrative runtime operation exists in this
slice. No fake production events are emitted for those unwired operations.

### 5. Local capture, batching, retry, and reference collection

The local JSONL spool is a bounded single-process synchronous append primitive.
It claims append ordering only for its own synchronous writes. It does not
claim fsync/power-loss durability, crash recovery, multi-process atomicity,
immutability, WORM behavior, or central availability.

Batches are deterministic canonical evidence containers. Batch digest identity
is derived from canonical event identity/stream/sequence/chain evidence and is
stable across export retry. Export retry metadata is outside the digest preimage,
so retry does not rewrite logical event identity or batch identity. Retry is
at-least-once and preserves event IDs exactly.

The reference collector is explicitly in-memory/mock evidence. It validates
schema versions, canonical payload/event/manifest digests, sequence continuity,
declared capture-recovery gaps, and conflicting duplicates. It deduplicates
exact redelivery only by the structured redelivery tuple, never correlation ID.
A batch consisting solely of previously accepted duplicates returns the original
receipt with duplicate evidence; mixed new/duplicate or conflicting overlap is
rejected loudly rather than partially repaired. Receipts are created only after
the batch has been accepted into the adapter's in-memory store and are labeled
`in-memory-reference` / process-memory-only evidence.

### 6. Export configuration truthfulness

`disabled` export mode is explicit operator-controlled unenforced evidence.
`local_spool` means only the local spool primitive exists. `operator_configured`
has no remote endpoint implementation in this slice; runtime composition fails
fast with a classified unwired-configuration error instead of pretending central
export exists.

### 7. Legacy boundary

Legacy local `write-safety-audit/v1` JSONL events lack event IDs, activation
IDs, stream identity, sequence, and chain digests. Importing them is deferred in
this implementation slice. The wrapping API applies only to trusted in-memory
producer payload events at emission time; it does not upgrade historical files
into producer-chain-verified evidence. Within one producer, rewrapping the same
trusted event object is rejected because that is the same emission occurrence.
Payload-content equality is not logical-event identity: two distinct business
invocations may coincidentally produce identical bounded fields and remain
distinct events. Callers must not use the wrapping API as a legacy-file or
post-hoc export importer.
