## Context

This implementation change references, rather than restates, the approved
architecture in `openspec/changes/design-hosted-operator-control-plane/`. The
merged design's phase 1 asks for offline contracts and validators only:
schema/types, canonical serialization, signed bundle verification,
deterministic effective-policy contract validation, validation reports, golden
vectors, malformed-input tests, and compromise/downgrade tests.

The implementation lives inside the existing `packages/adt-services` package
because that package is already the transport-agnostic service/policy layer
shared by CLI and MCP. No new publishable package is justified for a pure
contract module with no independent release lifecycle.

## Decisions

### 1. Signed payload coverage is non-self-referential

The signed payload is the bundle object after removing both top-level
`canonicalDigest` and `signature`. The canonical digest is SHA-256 over the
canonical UTF-8 serialization of that exact signed payload. The Ed25519
signature is also over those canonical signed-payload bytes. Digest and
signature metadata therefore live outside the bytes being digested and signed;
there is no exclusion ambiguity or self-referential digest.

### 2. Canonicalization accepts only JSON-compatible contract data

Canonical serialization sorts object keys and preserves array order. It
rejects undefined, functions, symbols, bigint values, class/container objects,
cyclic structures, non-finite numbers, non-plain objects, accessor properties,
non-plain or sparse arrays, custom properties on arrays, and malformed input
instead of silently stringifying arbitrary JavaScript values. Serialization
uses validated indexed data rather than input-controlled array methods. Calendar timestamps are
validated as real ISO-8601 instants rather than relying on host `Date.parse`
normalization. This keeps digests deterministic across runtimes and prevents
accidental evidence loss.

### 3. Trust anchors are explicit validator input

Bundles carry only signature metadata (`algorithm`, `keyId`, base64 signature). Validator input supplies Ed25519 public trust anchors as
SPKI DER encoded in base64. A bundle does not become trusted because it names
or embeds a key. Rotation continuity evidence is accepted only as structured
input for truthful reporting; this phase deliberately does not implement
enrollment, custody, or rotation authorization runtime. Configured anchors are
validated as well-formed Ed25519 SPKI keys before any signature trust decision
can depend on them.

### 4. Bundle-chain validation is offline and monotonic

A candidate bundle is checked against optional chain state supplied by the
caller: highest observed generation, current bundle identity/digest, offline
window state, deployment identity, and rollback pins. The validator rejects
generation regressions, conflicting payloads for an already-seen generation,
expired or inactive bundles, inconsistent offline windows, and rollback
payloads that do not match pinned target generations/digests. Rollback
metadata and externally supplied pins must cover exactly the same payload
family set; selectively ignored evidence is ambiguous and fails closed. A
bundle without rollback metadata reports rollback validation as unenforced
rather than passed. Superseded generations are never resurrected; rollback
must be represented by a newly issued higher-generation bundle. If neither
current nor highest-observed
chain evidence exists, anti-downgrade validation is reported as unenforced
rather than passed. If both chain positions exist, validation input must be
internally consistent and the true highest observed state is used. Offline-
window state is `lastSuccessfulSyncAt` validator input; when supplied, elapsed
offline use beyond the bundle window fails closed, and when absent the report
marks offline-window validation unenforced rather than green.

### 5. Payload validators preserve existing inventory semantics

Strict v1 bundles carry the complete payload-family set rather than allowing
an omitted control to look neutral. Identity/role and pruning contracts use
exact write-safety inventory surface, operation, and action identities. Object
and transport constraints retain
exact normalized matching, while package constraints are exact values or one
trailing prefix wildcard only. Canonical principal identity is a structured
tuple. Mutation-risk operations are identified by exact inventory risk class
and require positive role evidence semantics in the contract model. Pruning
fingerprint inputs are fixed, identity-bound, and exclude transient quota
exhaustion. Exact duplicate pruning projections are rejected because no
deterministic precedence exists. Quota weighted-cost rows are unique per
inventory entry and dimension. Audit export requires the canonical minimum
prohibited-field classes and cannot enable export with an empty payload-family
set. An exact operation tuple that matches multiple distinct inventory entries
is rejected as ambiguous rather than resolved by first-match order. Mutation-
dispatch weighted costs cannot target inventory entries classified as read.
Rollback metadata must pin at least one payload generation/digest pair.
Role-assignment revocation generations cannot precede their assignment
generations. Validation policies cannot be empty shells: required gates and
allowed evidence classes must each contain at least one explicit value. Quota
and server-ceiling payloads cannot be hollow control sets: profiles are
required, and each profile must carry at least one dimension or ceiling.
Strict v1 permits profile composition only across disjoint dimensions;
overlapping quota or ceiling dimensions have no deterministic precedence and
fail closed.

### 6. Reports are deterministic evidence, not runtime enforcement proof

Validation reports are `control-plane-validation/v1` documents with stable
check codes, deterministic ordering, artifact generations/digests, pass/fail
and unenforced evidence classes, environment fingerprints supplied by the
caller, and explicit non-claims. Failure reports do not echo unvalidated
bundle identity; subject identity is present only after successful validation.
Validation policy cannot inject arbitrary claims or non-claims into reports;
the built-in non-claims are fixed for this offline evidence class. The caller
owns the environment fingerprint, and it is reported only after validation
input itself succeeds; the bundle policy does not override it. Reports never
echo secrets, unvalidated key paths, or arbitrary input; failure messages are
fixed operator-safe text while stable machine-readable codes carry the
machine classification. Intentionally disabled quota
dimensions or audit export are reported as
operator-disabled unenforced evidence rather than active enforcement. Mock/
static/unit evidence cannot be generalized into live SAP, BTP, XSUAA,
high-availability, disaster-recovery, compliance, or production proof.

## Non-goals for this slice

- no runtime bundle cache, activation engine, discovery pruning, quota
  accounting, audit exporter, enrollment service, network synchronization, or
  hosted operations;
- no SAP/BTP validation claim;
- no committed private keys or secrets;
- no weakening of existing local write-safety or static pruning behavior.
