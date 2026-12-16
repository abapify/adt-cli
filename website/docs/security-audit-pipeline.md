---
title: Centralized audit pipeline design
description: Target design for centralized, tamper-evident write-safety audit evidence, clearly separated from the currently implemented local JSONL sink.
---

# Centralized audit pipeline design

This page describes the broader **target design**, not a deployed central
feature. The production audit capability remains the optional local
`write-safety-audit/v1` JSONL sink described in the
[security posture](/security#local-write-safety-audit-events). That sink is
disabled by default and is not centralized, tamper-evident, retention-managed,
SIEM-exported, SAP BTP-integrated, or compliance-grade.

A phase-4 control-plane implementation slice now also provides local
machine-checkable audit primitives in `@abapify/adt-services`:
`centralized-audit-envelope/v1` contracts, canonical digest/sequence chain
helpers, a bounded local JSONL envelope spool, deterministic batch construction,
at-least-once retry helpers, and a reference in-memory collector. These are
runtime-contract and test/reference evidence primitives only. The spool claims
synchronous single-process append ordering only; it does not claim fsync,
crash/power-loss durability, multi-process atomicity, immutable/WORM storage,
central availability, retention, or production collection. The collector is
explicit process-memory-only mock evidence, not a hosted collector.

The phase-5 local deployment-validation workflow can emit the existing
`preflight`, `canary`, `postflight`, and `rollback_rehearsal`
control-plane audit payload actions when a runtime capture hook is configured.
Those events are bounded digest/count/evidence-class metadata for local static,
mock, rehearsal, or process-local runtime stages. Capture failure is explicit
best-effort evidence and
never changes bundle admission, activation, rejection, or rollback authority.
This remains neither centralized production audit nor immutable/WORM/SIEM
evidence.

The normative design proposal for this target architecture is the OpenSpec
change
[`design-centralized-audit-pipeline`](https://github.com/abapify/adt-cli/blob/main/openspec/changes/design-centralized-audit-pipeline/design.md).
If this page and the OpenSpec design disagree while the change is under review,
the OpenSpec artifacts are the precise design contract.

## What exists today

The current local sink captures security-relevant write-policy decisions before
mutation dispatch when explicitly configured. It records bounded evaluator
metadata, invocation correlation ids, evaluation point (`surface` or
`effective-transport`), exact object/package/transport audit subjects when
known, and truthfully labeled principal metadata when genuinely known. It uses
redaction by construction: source code, passwords, tokens, authorization
headers, URLs in payload or raw invocation input, SAP response payloads, raw
invocation objects, and credential material are not copied into audit events.
Subject fields (object type/name, package name, transport request, and
principal identifiers) are copied as bounded values and are not redacted. Do
not place secrets or URLs in those fields.

The current runtime activation boundary snapshots policy, invocation, and audit
metadata. Effective-transport audit de-duplication is intentionally scoped to
that activation context. A network-level SAML reauthentication retry inside the
same activation can re-enter the pre-dispatch hooks with the same canonical
evaluation tuple, so it does not emit a second effective record. Separate
logical invocations or activations are not suppressed. This is not a
distributed or central deduplication mechanism.

Local audit failure semantics are fail closed for allowed mutations: if a
required mutation event cannot be written before dispatch, the mutation is not
dispatched. A deny remains denied even if auditing the deny fails. Ordinary
unambiguous read-only operations are not selected for audit and remain
available.

None of that creates a central audit service.

## Target pipeline

The future pipeline is layered so each trust and failure boundary is explicit:

1. **Producer events** — CLI, MCP, explicit SDK/service enforcement, and any
   future REST write surface emit bounded write-safety decision events.
2. **Local admission capture** — required mutation evidence is written locally
   before dispatch in the default fail-closed mode.
3. **Batching/export** — a deployment-local exporter sends closed local batches
   after capture using retryable at-least-once delivery.
4. **Central collection** — a collector authenticates the producer/deployment,
   validates schema and integrity metadata, stores canonical batches, and
   returns receipts only after persistence according to its documented storage
   mechanism; otherwise it returns classified retryable/permanent failures.
5. **Integrity sealing** — canonical serialization, sequence/hash verification,
   optional signatures, immutable/object-lock storage, and optional external
   anchors provide layered tamper evidence.
6. **Retention/archive** — hot indexed evidence and immutable archive evidence
   have separate operator-owned lifecycles.
7. **Query/review** — reviewers query derived indexes while canonical evidence
   remains traceable to immutable source batches.
8. **SIEM/compliance consumption** — downstream adapters translate canonical
   batches for deployment tools without becoming default mutation admission
   dependencies.

Canonical newline-delimited JSON batches with a versioned manifest are the
preferred interchange substrate because they match the TypeScript/JSON runtime
model and are simple to verify independently. OTLP, RFC 5424 syslog, cloud
object storage, and SIEM-specific importers are possible downstream adapters,
not proof of central governance or immutable evidence by themselves.

## Correlation and ordering design

The future envelope is designed around distinct identifiers rather than one
overloaded correlation field:

- the existing invocation `correlationId` groups initial and effective
  evaluations for one command, tool call, programmatic invocation, or future
  REST request;
- `evaluationPoint` keeps initial surface and effective/pre-dispatch transport
  decisions distinct;
- `activationId` identifies the runtime activation context and explains the
  scope of local effective-event de-duplication without becoming user, session,
  or principal identity;
- `eventId` identifies one logical event and is preserved across export retry;
- producer instance, audit-stream identity, and monotonic producer sequence
  identify ordering within one stream only.

There is no claimed total order across independent CLI, MCP, SDK, REST,
process, container, or machine instances. Producer timestamps are local clock
observations, not trusted global ordering proof. Central analysis must use
producer stream/sequence, collector ingest order, correlation metadata, and
immutable object references together.

Export is at-least-once. Retried delivery preserves event and sequence identity
so exact redelivery can be recognized. Distinct events that merely share an
invocation correlation id must not be collapsed.

Existing local `write-safety-audit/v1` files do not contain the future envelope
metadata. If they are ever imported centrally, importer-assigned file/offset and
receipt metadata must remain import provenance. The importer must not invent
producer sequence, activation identity, ordering, causal completeness, duplicate
suppression, or producer-chain verification for legacy lines.

### Implemented local envelope semantics in this slice

The implemented producer envelope lineage is `centralized-audit-envelope/v1`.
It can wrap a trusted emission-time `write-safety-audit/v1` payload without
rewriting that payload and can carry bounded control-plane payload-family
events. Event IDs are trusted-runtime generated and preserved across export
retry. Producer sequence is monotonic only within one `(deploymentId,
instanceId, streamId)` stream; producer timestamps remain local clock
observations. Redelivery deduplication uses the canonical structured tuple of
deployment, instance, stream, sequence, and event ID. Invocation correlation
IDs group evidence but are never uniqueness keys.

Payload/event digests are SHA-256 over canonical JSON, not incidental object
formatting. Local capture failure is explicit best-effort health evidence and
never changes a write-safety or quota decision. A later captured event can carry
bounded capture-recovery metadata for missing sequence numbers, but missing
event contents are never reconstructed. Disabled export is explicit unenforced
operator evidence. `operator_configured` remote export currently fails fast as
unwired because no remote endpoint implementation exists in this slice.

Historical pre-envelope write-safety JSONL import is not implemented. Legacy
lines are not producer-chain verified, and no importer-assigned sequence,
activation, ordering, or chain metadata is fabricated.

## Failure and availability boundaries

The default target remains **local-capture fail-closed admission**: required
mutation evidence must be locally written before dispatch. In the implemented
JSONL sink, that means the synchronous append call completes before dispatch;
it is not a claim of fsync, power-loss survival, filesystem crash durability,
or atomic multi-process append behavior. A future spool or checkpoint design
may claim stronger durability only for exact flush/fsync/atomic-rename and
acknowledgement mechanisms it implements and tests. Central collection may lag
during outages and creates retry/gap health evidence instead of retroactively
changing the mutation outcome.

A future strict central-admission mode could require collector acknowledgement
before mutation dispatch. That mode is not implemented and must remain an
explicit operator choice because collector or network failure would then reduce
mutation availability.

A producer cannot truthfully reconstruct an audit event it failed to capture.
Recovery markers and sequence gaps can show that capture failed or evidence is
missing; they cannot prove what the missing decision was.

## Tamper evidence: layers and limits

The recommended target layering is:

1. canonical JSON serialization before digesting or signing;
2. producer instance identity, monotonic sequence, and hash-chain metadata;
3. collector validation with loud rejection or quarantine;
4. immutable object storage or WORM/object-lock retention where the deployment
   platform actually provides it;
5. optional signed batches and external digest anchoring when key ownership and
   operating procedures exist.

These controls have bounded meaning:

- canonicalization removes representation ambiguity but is not security by
  itself;
- a keyless hash chain stored in the same mutable file can be rewritten and
  recomputed by an attacker;
- a valid signature proves only that whoever controlled the key signed that
  unmodified batch, not that events are true or complete;
- immutable storage protects stored objects but cannot validate events that
  were false, omitted, or altered before storage;
- external anchoring can show that a digest existed according to that anchor
  system, not that the underlying audit content is correct.

The design therefore uses the terms tamper-evident and integrity-verifiable,
not tamper-proof.

## Retention, privacy, and review

Retention periods are operator policy, not repository-supplied compliance
numbers. The design separates hot indexed retention, archive retention,
rotation, legal hold, deletion, backup propagation, and downstream SIEM/index
copies. Immutable retention can conflict with deletion requests; that conflict
must be disclosed before deployment rather than hidden.

Object, package, and transport names are retained because they are the audited
policy subjects, but they are still internal inventory metadata under operator
data-governance rules. Payload minimization remains by construction. Derived
privacy views may use keyed pseudonyms for principal identifiers; pseudonyms
remain linkable while key material exists and are not anonymity. Privacy
transformations must not silently edit canonical integrity-protected evidence.

Principal provenance remains deliberately limited. MCP trusted transport
identity is recorded only when genuinely supplied by the trusted identity path.
Connection usernames remain connection metadata. CLI principal metadata remains
omitted unless a future trusted identity boundary exists. Producer identity,
bearer credentials, operating-system users, and SAP connection users are not
interchangeable proof of end-user identity.

## SAP BTP boundary

SAP BTP Audit Log Service is a **future adapter boundary only**. This
repository slice does not contain validated official endpoint, schema,
authentication, acknowledgement, retention, deletion, immutability, or
compliance details for that service, and no live tenant validation was
performed. Those details are therefore intentionally absent here rather than
invented.

A future adapter proposal must first document the exact official evidence,
validate mock contract behavior, identify credential requirements, and label
live-tenant validation separately. Until then, SAP BTP Audit Log Service must
not be represented as an existing integration.

## Compliance mapping without overclaiming

The design can help buyers discuss common control expectations:

| Expectation                        | Target design mechanism                                                                         | Still owned by the deployment/auditor                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Traceability                       | Correlation, evaluation-point, activation, subject, producer, and immutable-source metadata     | Coverage analysis, surface completeness, reviewer procedures               |
| Integrity                          | Canonicalization, sequence/hash verification, optional signatures, immutable retention, anchors | Key custody, storage configuration, compromise analysis, anchor trust      |
| Retention                          | Hot/archive separation, legal-hold and deletion boundaries                                      | Actual schedules, backup propagation, legal obligations, platform proof    |
| Access control and review          | Central authenticated access and review design boundary                                         | Identity/authorization implementation, least privilege, access review      |
| Availability and incident response | Local fail-closed evidence, export health, sequence gaps, retry/quarantine                      | Monitoring, disaster recovery, incident procedures, restore tests          |
| Privacy/minimization               | Redaction by construction, bounded fields, pseudonymized views                                  | Lawful basis, residency, subject rights, downstream copies, key governance |

This is not a SOC 2, ISO/IEC 27001, GDPR, HIPAA, PCI, SAP certification, legal
compliance, or audit-sufficiency claim. Use of immutable storage or an external
audit service would not change that by itself.

## Implementation phases

The design is intentionally implementable in evidence-separated phases:

1. **Phase 0: current baseline** — existing optional local JSONL sink and fail-closed
   mutation audit behavior.
2. **Phase 1: offline contracts and verifiers** — canonical serialization, envelope
   validation, sequence/hash-chain verifier, batch manifest, golden vectors,
   malformed-input and tamper tests. This can be implemented locally without
   cloud or SAP credentials.
3. **Phase 2: exporter and reference collector** — durable checkpoints, batching,
   retries, sequence-gap detection, quarantine, ingest receipts, and reference
   storage. Emulator evidence must be labeled as emulator-only.
4. **Phase 3: retention/query/review and SIEM adapters** — operator lifecycles,
   privacy views, access-control integration, downstream mappings, and
   deployment interoperability evidence.
5. **Phase 4: external audit-service adapters** — only after official documentation,
   credential design, mock contract tests, and explicitly labeled live-tenant
   validation.
6. **Phase 5: hosted control plane** — central governance, identity-aware policy,
   enrollment, key custody, review workflows, and multi-instance operation are
   later work. The proposed parity-layer boundary is documented separately in
   the [hosted operator control-plane design](/security-control-plane); it is
   still future work, not an implemented hosted service.

No live SAP/BTP validation, production central collector, SIEM integration,
WORM proof, exactly-once delivery, global ordering, or completeness guarantee
is claimed for the current repository state.
