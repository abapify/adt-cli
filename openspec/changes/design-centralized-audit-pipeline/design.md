# Design: centralized tamper-evident audit pipeline

## Scope and evidence posture

This design is the target architecture for moving write-safety evidence beyond the implemented optional local JSONL sink. It is not an implementation claim. The only currently implemented audit behavior is the `write-safety-audit/v1` local synchronous sink documented by `add-write-safety-audit-log`: disabled by default, local-file based, not centralized, not tamper-evident, not retention-managed, not SIEM-exported, and not compliance-grade.

No live SAP or SAP BTP validation is available or claimed for this design. No SAP BTP Audit Log Service endpoint, request schema, authentication flow, retention behavior, or service-level assurance is specified here because no validated official service contract is present in this repository and no tenant validation was performed in this slice.

## Layered pipeline architecture

The target pipeline has explicit trust and failure boundaries:

1. **Producer decision event** — CLI, MCP, explicit SDK/service enforcement, and future REST write enforcement construct bounded write-safety decision events from evaluator metadata. Existing redaction-by-construction and fail-closed mutation admission semantics remain intact.
2. **Activation-scoped runtime capture** — each surface invocation activates a runtime context containing immutable policy, invocation, and audit metadata snapshots. Initial `surface` and later `effective-transport` events share the invocation correlation id but remain separate events. Effective-event de-duplication remains scoped to one activation context and is not a central or cross-process deduplication guarantee.
3. **Local admission capture** — the minimum mutation-admission evidence boundary remains local and synchronous. In the current implementation this is a JSONL append file. Synchronous append completion is not a crash-durability claim: the current sink does not promise fsync/power-loss durability or atomic multi-process appends. A future implementation may introduce a structured local spool, but writing required mutation evidence must still complete before dispatch in the default fail-closed mode and any stronger crash-durability claim must define explicit flush/checkpoint semantics.
4. **Batching and export** — a deployment-local exporter reads completed local records or spool segments and forwards batches after the admission decision. Export is at-least-once, retryable, and normally outside the mutation path so central outages do not make every mutation unavailable.
5. **Central collection** — a collector authenticates the producer or deployment identity, validates schema/version, canonicalizes the batch, verifies sequence and integrity metadata where present, records ingestion metadata, stores the canonical batch, and returns a receipt only after the batch is persisted according to the collector deployment's documented storage-durability mechanism; otherwise it returns a classified retryable/permanent failure.
6. **Integrity sealing** — the collector verifies producer sequence/hash-chain metadata and applies its own batch digest, storage object digest, optional signature, and immutable retention controls. Verification failures are quarantined or rejected loudly rather than silently repaired.
7. **Retention and archive** — hot indexed storage supports operator review and recent investigations. Archive storage preserves canonical immutable batches according to operator-configured retention and legal-hold policy.
8. **Query and review** — reviewers query indexed metadata and retrieve canonical evidence batches. Query systems are replicas or indexes, not the system of evidence unless they preserve immutable source references and verification metadata.
9. **SIEM/compliance consumption** — downstream adapters translate canonical batches to the deployment's chosen SIEM or compliance tooling. Those consumers are not in the mutation admission path by default and must preserve correlation/source references back to canonical evidence.

The design deliberately separates **mutation admission evidence** from **central analytics availability**. A mutation must not be allowed without its required local audit record in fail-closed mode. Central collection may lag under outage unless a future operator-selected strict central-admission mode is implemented and documented with its availability cost.

## Contract lineage and envelope model

The existing `write-safety-audit/v1` event remains the producer decision payload. A future pipeline envelope should wrap rather than rewrite it so local evidence and central evidence can be compared. The envelope is a design contract, not a shipped production API in this slice.

Required envelope concepts:

| Field group                           | Required semantics                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `envelopeSchemaVersion`               | Versioned independently, initially `write-safety-audit-envelope/v1` in the design. Consumers reject unknown major versions rather than guessing.                                                                                                                                                                                                                                                    |
| `event`                               | The exact bounded producer decision event, including its own `schemaVersion`, timestamp, surface, operation, decision, evaluation point, policy version, subject metadata, and correlation id.                                                                                                                                                                                                      |
| `eventId`                             | Unique logical identifier for one audit event (for example, a UUID). Retransmission preserves it; a genuinely new evaluation gets a new id.                                                                                                                                                                                                                                                         |
| `invocationCorrelationId`             | Copied from the event for indexing. It groups initial and effective evaluations belonging to the same command/tool/programmatic invocation; it is not an event uniqueness key.                                                                                                                                                                                                                      |
| `activationId`                        | Identifier for one surface-created write-safety runtime activation context. It explains the scope of local effective-event de-duplication and correlates exact invocations expanded within that activation. It must not be treated as a user or session identity.                                                                                                                                   |
| `producer`                            | Structured surface, surface operation family, runtime/package version where available, deployment identity (`deploymentId`), deployment-owned node identity, random producer-instance identity (`instanceId`), and audit-stream identity (`streamId`). A process restart creates a new producer-instance identity; independent sequence streams within one instance use distinct stream identities. |
| `producerSequence`                    | Monotonic unsigned integer within one audit stream. Deployment, producer-instance, stream, sequence, and event identities together form the redelivery idempotency key; sequence alone is ordering evidence only inside its owning stream.                                                                                                                                                          |
| `previousEventDigest` / `eventDigest` | Optional in the first local-verification phase, required before claiming producer-chain tamper evidence. Digests are over canonical serialization, not incidental JSON whitespace/key order.                                                                                                                                                                                                        |
| `emission`                            | Producer emission timestamp, clock-source classification, retry count for export delivery, and original/local capture timestamp. Producer time is evidence metadata, not trusted global ordering.                                                                                                                                                                                                   |
| `failure`                             | Optional bounded pipeline metadata for gap/recovery markers, export failure classification, or local audit failure diagnostics. It must not include secrets, payloads, URLs, or unbounded error text.                                                                                                                                                                                               |
| `ingest`                              | Collector-assigned receipt id, authenticated producer/deployment identity, ingest timestamp, object location, storage digest, verification status, and canonical batch reference. Collector metadata is added centrally and never rewritten into the original producer event.                                                                                                                       |

The canonical tuple for redelivery deduplication is `(producer.deploymentId, producer.instanceId, producer.streamId, producerSequence, eventId)` or an explicitly versioned equivalent structured key. Implementations must not concatenate variable-length strings into an ambiguous bare key; use structured storage keys, JSON tuple encoding, or a hash of canonical tuple encoding.

### Legacy local-event import boundary

Existing `write-safety-audit/v1` files do not contain event ids, activation ids, producer instance identity, producer sequence, or chain digests. A future importer must not fabricate those values as if producers had emitted them. It may import legacy lines with explicit import provenance such as source-file identity, byte/line offset, import time, and importer identity; those importer-assigned values support storage bookkeeping only. Pre-import ordering, activation grouping, causal completeness, duplicate suppression, and tamper evidence remain unknown. Legacy-imported evidence must be labeled accordingly and must not be represented as producer-chain verified.

## Correlation and ordering semantics

Correlation is intentionally multi-dimensional:

- `correlationId` in the existing event is generated once per CLI command execution or MCP tool invocation and reused by the initial and effective/pre-dispatch evaluations. The explicit SDK/service helper may supply an equivalent invocation boundary. Future REST writes must generate one per authenticated request invocation at the server-owned enforcement boundary.
- Multiple exact invocations expanded from one command/tool call may share that invocation correlation id. Their object, package, transport, action, and evaluation-point fields remain distinct evidence.
- `evaluationPoint` distinguishes `surface` from `effective-transport`. A central pipeline must not collapse those records as duplicates merely because they share a correlation id.
- `activationId` is scoped to the runtime activation snapshot. It may correlate multiple exact expanded invocations and explains local de-duplication boundaries. It is not durable across processes unless the activation itself is durably defined by a future implementation.
- `eventId` identifies one logical emitted event. Export retry preserves it. A retried business invocation is a new invocation and therefore gets a new invocation correlation id unless the calling surface explicitly models the retry as the same logical invocation; this design does not infer that across processes.
- `producerSequence` orders events only within one producer instance/stream. There is no total order across independent processes or machines.
- Producer timestamps are local clock observations. They may be incorrect, skewed, or malicious. Ordering claims must rely on producer sequence for same-stream order, collector ingest order for arrival order, and immutable object ordering where applicable. Correlation ids establish grouping, not causality proof.
- Effective transport evaluation happens after surface evaluation within one activation in normal execution. The pipeline may use sequence within the same producer stream as supporting evidence, but it must still tolerate missing surface events caused by selection rules, process crashes, capture gaps, or future surface wiring differences.
- Distributed retries and concurrent CLI/MCP/server processes can produce interleaved events. Consumers must query by correlation id, activation id, object/transport subject, event id, sequence gap, and ingest time rather than assuming one global ordered log.

Effective audit de-duplication in the current runtime is deliberately activation-context scoped and uses exact canonical evaluation tuples. The pipeline must preserve that semantics: it prevents repeated effective records for the same materialized mutation within one activation, including a network-level SAML reauthentication retry that re-enters pre-dispatch hooks with the same canonical evaluation tuple. It does not suppress separate logical invocations or business retries, separate activations, distinct transports, distinct objects, or initial-vs-effective evaluation points.

## Audit failure and gap semantics

Failure semantics differ by boundary:

1. If a required mutation audit record cannot be written to the local admission sink, the mutation fails closed before dispatch. This implemented behavior is non-negotiable in the default mode.
2. If auditing a deny fails, the operation remains denied. Audit failure must never convert a deny into an allow.
3. Ordinary unambiguous successful read-only operations are not selected for audit and remain available when the optional audit path is broken.
4. The implemented JSONL sink's synchronous append is an admission-ordering boundary, not proof of survival across process crash, power loss, filesystem failure, or multi-process interleaving. A future local spool or exporter checkpoint may claim stronger durability only for the exact flush, fsync, atomic-rename, and acknowledgement semantics it implements and tests.
5. Central export, collector, SIEM, object-storage indexing, and compliance tooling failures do not retroactively invalidate a mutation already admitted under local-capture mode. They create pipeline health evidence and operator alerts.
6. A producer cannot truthfully write the event it failed to write into the same broken sink. Recovery may emit a bounded gap/recovery marker when local capture resumes, but that marker is evidence of observed failure, not reconstruction of missing decisions. Sequence gaps and missing acknowledgements remain the primary machine-checkable signal.
7. If an operator later chooses strict central-admission mode, a mutation requires collector acknowledgement before dispatch. That mode trades mutation availability for stronger central evidence freshness, requires explicit deployment documentation, and is not the default or implemented posture.
8. Batch redelivery is at-least-once. The collector must deduplicate exact redeliveries using structured identity/sequence keys while preserving duplicate copies or rejection evidence according to policy. It must not treat distinct events sharing a correlation id as duplicates.

## Principal provenance

Principal metadata remains provenance-labeled rather than proof-inflated:

- MCP trusted transport identity may be recorded only when the existing request-identity hook genuinely supplies it.
- A connection username may be recorded only when it actually established the connection used by the invocation, and must remain labeled as connection metadata rather than a verified end-user principal.
- CLI principal metadata remains omitted unless a future trusted CLI identity boundary exists. Operating-system user or terminal ownership may be deployment evidence outside the event, but this design does not claim it as authenticated SAP or end-user identity.
- Future REST bearer authentication proves caller credential possession only. Mapping that credential to a person, service account, or SAP principal requires deployment-owned identity evidence and must be separately labeled.
- Envelope producer identity proves which software/deployment stream emitted evidence only to the extent its authentication key is protected. It is not end-user identity.
- Pseudonymization may replace direct principal identifiers with keyed HMAC pseudonyms in query/index copies. Pseudonyms remain linkable while the key and mapping exist; they are not anonymity. Canonical evidence retention and privacy-minimized views should be separated so privacy transforms do not silently alter evidence.

## Tamper-evidence options and honest limits

Tamper evidence is layered. No layer proves that the original policy evaluation or reported SAP operation was truthful.

| Layer                                                                       | What it can show                                                                                                                                             | What it does not show                                                                                                          |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Canonical serialization (for example RFC 8785 JSON Canonicalization Scheme) | Digests and signatures are independent of whitespace and object key order.                                                                                   | Nothing about event truth, capture completeness, or storage immutability.                                                      |
| Producer sequence numbers                                                   | Missing or reordered events within one stream are detectable when sequence continuity is verified.                                                           | A producer can omit events before sequence assignment, fork streams, or roll back if keys/state are controlled by an attacker. |
| Producer hash chain                                                         | Post-hoc modification of a preserved chain segment is detectable when an independently anchored head or later checkpoint exists.                             | A keyless chain stored in the same mutable file can be recomputed after rewriting; it is not proof by itself.                  |
| Signed batches                                                              | A batch was signed by whoever controlled the producer/collector signing key and was not modified after signing.                                              | It does not prove the signer was uncompromised or that events are complete/truthful.                                           |
| Collector verification and quarantine                                       | Invalid schema, sequence, digest, or signature evidence is visibly rejected/quarantined rather than silently accepted.                                       | It cannot reconstruct events never delivered.                                                                                  |
| Immutable/WORM/object-lock storage                                          | Stored objects cannot be altered or deleted through ordinary means for the configured retention period, subject to the storage platform's actual guarantees. | It does not make false original events true, prove pre-storage completeness, or remove the need for access control.            |
| External timestamp/transparency anchoring                                   | A digest existed by the anchor time according to the external anchoring system.                                                                              | It does not validate event content or prove legal/evidentiary sufficiency.                                                     |
| External audit service                                                      | May provide operator-managed retention and independent storage semantics only after validated against official documentation and a real tenant.              | Unknown until validated; this design claims no SAP BTP service behavior.                                                       |

Recommended target layering is:

1. canonical serialization of event and batch contracts;
2. producer instance identity plus monotonic sequence and digest chain;
3. collector verification with loud quarantine/rejection;
4. immutable object storage or WORM/object-lock retention for canonical batches;
5. optional signed batches and external digest anchoring when key-management/operational ownership exists;
6. optional external audit-service adapter only after the service contract is validated.

SHA-256 is the initial digest design because it is available in Node.js `crypto` and adequate for collision resistance in this design. Ed25519 is the preferred batch-signature design where deployment key management exists because Node.js supports it and keys are small. Algorithm agility must be versioned; no cryptographic agility claim is needed for the current unimplemented design.

## Retention, lifecycle, and privacy

Retention is operator policy, not a universal compliance number. The design separates:

- **Hot evidence/index retention** — recent canonical batches plus indexed metadata for investigation. The repository does not prescribe a universal period or label one as compliance.
- **Archive evidence retention** — immutable canonical batches retained for an operator-defined period. Longer retention increases privacy and security exposure; shorter retention may violate customer obligations. The operator owns the decision.
- **SIEM/index copies** — downstream copies may have shorter independent retention, but deleting them does not alter canonical evidence. Likewise canonical deletion does not automatically prove downstream deletion.
- **Rotation** — local files/spool segments rotate by size/time and are closed before export. Existing local JSONL rotation remains operator-managed. Future implementation must test crash recovery at segment boundaries.
- **Legal hold** — a hold suspends deletion for identified evidence scope. It must not broaden access or silently disable privacy controls outside the hold scope.
- **Deletion** — deletion means deletion from systems within documented propagation boundaries. Immutable/WORM retention can make deletion impossible until retention expiry; this conflict must be disclosed before deployment. Key shredding may reduce pseudonymous identifiability but is not proof that all copies or backups are erased.
- **Access control** — central evidence access requires deployment-owned authentication, authorization, and review procedures. This repository design does not implement a central access-control plane.
- **Object/package/transport subjects** — these are necessary audited policy subjects. Treat them as internal inventory metadata, not secrets by default. Operators must still classify them under their own data-governance rules because names can reveal customer/project information.
- **Subject metadata boundary** — object type/name, package, transport, and principal identifiers are copied as bounded values and are not redacted. Callers and operators must not place secrets or URLs in those fields.
- **Payload exclusion** — source code, passwords, tokens, authorization headers, URLs in payload or raw invocation input, SAP response payloads, and raw invocation objects remain outside the audit event by construction. Future enrichment may add only declared bounded fields after privacy review.
- **Redaction** — pipeline redaction is minimization before evidence creation, not post-hoc rewriting of canonical evidence. Query/index copies may pseudonymize or omit fields; canonical batches must preserve integrity and therefore cannot be silently edited.

## SIEM and export architecture

The durable interchange substrate should be canonical newline-delimited JSON batches in object storage or an equivalent append-only repository because it is simple, language-neutral, diff/verifier friendly, and already aligned with the TypeScript/Node runtime's JSON event model. A batch manifest carries schema version, canonicalization version, producer identity, sequence range, event count, payload digest, chain head, optional signature, and storage digest.

Downstream adapters can translate canonical batches to:

- **OTLP logs** for OpenTelemetry-capable pipelines, mapping stable fields to attributes while preserving canonical batch/event references;
- **RFC 5424 syslog** for legacy collectors, with bounded structured data and explicit truncation semantics;
- **cloud/object storage** such as S3-compatible object-lock containers where available;
- **SIEM-specific HTTP/file importers** owned by deployments.

OTLP or syslog must not become the mutation admission dependency. They are export formats, not evidence of central governance. Syslog in particular has size, truncation, and deployment-specific reliability constraints; it must not be represented as immutable audit storage.

Backpressure behavior is explicit:

- Local capture space exhaustion is an admission-audit failure for required mutation events and therefore fails closed.
- Export queue saturation after successful local capture triggers operator-visible health failure, batch retention, and retry. It does not block already admitted mutations in local-capture mode.
- A future strict central-admission mode may apply backpressure to mutations by requiring central acknowledgement. That mode must be opt-in, measured, and documented because collector or network failure then mutates availability.
- Exporters must bound memory by spooling to disk or refusing/escalating overflow rather than unbounded buffering.
- Export delivery is at-least-once. Exactly-once central visibility is not claimed; idempotent dedupe and sequence-gap detection are the design controls.
- Multi-instance deployments write separate producer streams. They do not share sequence numbers or claim global ordering.

## SAP BTP Audit Log Service boundary

SAP BTP Audit Log Service is a **future adapter boundary only** in this design. This repository slice has no validated official local copy of the service contract and no live tenant evidence. Therefore the design does not state endpoint paths, request/response fields, authentication scopes, message categories, retention guarantees, deletion semantics, ordering guarantees, or compliance claims for that service.

A future BTP adapter proposal must first record evidence for:

1. the exact official documentation version/date and service plan/scope;
2. authentication, authorization, tenancy, and principal semantics;
3. event schema, size limits, category/severity model, required fields, and timestamp semantics;
4. batching, retry, duplicate, ordering, acknowledgement, and failure behavior;
5. retention, deletion/legal-hold, export, access-control, and audit-review behavior;
6. whether service storage is immutable or tamper-evident in a way SAP contractually documents;
7. data-protection/residency constraints and operator responsibilities;
8. local mock/contract tests plus separately marked live-tenant validation.

Until then, the only truthful adapter boundary is input/output shaped: it would accept verified canonical envelopes/batches, translate only documented fields, preserve canonical source references, classify acknowledgements as durable/retryable/permanent according to validated service behavior, and never silently drop unknown or unmappable events. Unvalidated fields must be omitted or explicitly marked unvalidated in design artifacts.

## Compliance-control mapping without overclaiming

This mapping helps buyers compare the target design with common control expectations. It is not a SOC 2, ISO/IEC 27001, GDPR, HIPAA, PCI, SAP, or legal-compliance claim. Certification and legal sufficiency depend on the deployed service, operator procedures, contracts, evidence, and auditors.

| Control expectation                         | Target design control                                                                                                                    | Current repository status                                            | Residual operator/auditor concern                                                              |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Traceability of security-relevant decisions | Correlation ids, evaluation points, activation ids, exact operation/subject metadata, producer identity, and immutable source references | Local decision events exist; central correlation/query does not      | Coverage gaps for non-wired surfaces and incomplete inventory must be assessed.                |
| Integrity/tamper evidence                   | Canonical serialization, sequence/hash verification, optional signatures, immutable storage, external anchors                            | None beyond conservative local file handling in the implemented sink | Key custody, storage-platform configuration, anchor trust, and compromise scope.               |
| Retention and disposal                      | Hot/archive separation, object-lock/WORM option, legal-hold and deletion boundary documentation                                          | Operator-managed local files only                                    | Actual retention schedule, backup propagation, privacy obligations, and platform evidence.     |
| Access control and review                   | Central authenticated access, reviewer procedures, query audit, least privilege                                                          | Not implemented centrally                                            | Identity provider integration, authorization model, reviewer independence, and access logging. |
| Availability and incident response          | Local fail-closed admission evidence, export health, sequence gaps, retry/quarantine alerts                                              | Local fail-closed sink exists; central health does not               | Monitoring ownership, disaster recovery, restore tests, and incident procedures.               |
| Privacy/data minimization                   | Redaction by construction, bounded fields, principal provenance, pseudonymized views, retention ownership                                | Local event contract implements minimization by construction         | Lawful basis, subject rights, residency, downstream copies, and pseudonym-key governance.      |
| Change/configuration control                | Versioned schemas, explicit deployment modes, acceptance gates, OpenSpec change history                                                  | Specs and local tests exist for the local sink                       | Deployment configuration management and independent review.                                    |

## Implementation phases and acceptance gates

### Phase 0 — current implemented baseline (already exists)

- Optional local `write-safety-audit/v1` JSONL sink, disabled by default.
- Security-relevant selection, bounded event construction, correlation ids, initial/effective evaluation points, activation snapshots, activation-scoped effective de-duplication, and fail-closed mutation audit semantics.
- Evidence: existing unit/integration/mock tests only; no centralized or live SAP/BTP validation.

### Phase 1 — local machine-checkable design contracts (first implementable locally)

Deliver only after a separate implementation proposal:

- canonical JSON serialization module and golden test vectors;
- versioned envelope schema/types with invalid-version rejection tests;
- producer sequence/hash-chain calculator and independent verifier;
- batch manifest format and tamper detection tests;
- local spool segment format/rotation crash tests if a spool replaces direct export files.

Acceptance gate: deterministic offline tests prove canonicalization, digest mismatch detection, sequence-gap detection, duplicate redelivery recognition, malformed input rejection, and no production behavioral regression. No cloud credential or live service is required.

### Phase 2 — deployment-local exporter and reference central collector

- Exporter reads closed local segments, batches events, retries with bounded backoff, persists checkpoints, and reports health.
- Reference collector validates envelope/batch schema, verifies chain/signature metadata when present, assigns ingest metadata, writes canonical immutable batches, and exposes health/receipt behavior.
- Local object-storage emulator or filesystem-backed reference mode may be used for tests, but must not be marketed as WORM unless the deployment platform actually provides that property.

Acceptance gate: integration tests cover crash/redelivery duplicates, sequence gaps, corrupted batches, backpressure, multi-producer interleaving, clock skew, local-capture versus strict-admission behavior, and stdout/stderr stream isolation. Deployment credentials may be needed for real object-lock validation; emulator evidence must be labeled as emulator-only.

### Phase 3 — retention/query/review and SIEM adapters

- Hot index lifecycle, archive retention metadata, legal-hold/deletion workflow documentation, pseudonymized views, access-control integration, and reviewer runbooks.
- OTLP/syslog/SIEM/object-storage adapters translate canonical batches without becoming admission dependencies.

Acceptance gate: operator-mode tests and deployment evidence prove configured retention behavior, access-control enforcement, adapter mapping fidelity, truncation/rejection behavior, and recovery from downstream outages. Customer SIEM interoperability remains environment-specific.

### Phase 4 — validated external audit-service adapters

- SAP BTP Audit Log Service or another external audit service may be added only after official documentation review, credential handling design, mock contract tests, and explicitly labeled live-tenant validation.
- Any unvalidated service behavior remains out of the implementation and documentation claims.

Acceptance gate: exact evidence links and test results distinguish mock, emulator, and live validation. Failure/retry/acknowledgement semantics are validated. No compliance inference is made merely because an external service is used.

### Phase 5 — hosted control-plane integration (`adt-wzqd.12` and later)

- Central policy governance, identity-aware scopes, quotas, audit evidence review, deployment enrollment, key custody, and multi-instance control-plane operation belong to hosted-control work outside this design slice.
- This slice defines audit contracts and boundaries those systems can consume; it does not implement or claim them.

## Validation boundaries

Permissible evidence now:

- strict OpenSpec validation of this design change;
- documentation structure/freshness checks and website production build;
- existing package tests/typecheck/lint/build evidence for the already implemented local sink when affected files require it;
- formatting and whitespace checks.

Not available or not claimed now:

- no live SAP mutation dispatch;
- no live SAP BTP Audit Log Service tenant validation;
- no production central collector, SIEM, WORM/object-lock, key-management, or external-anchor validation;
- no legal, certification, or compliance determination;
- no proof that principal identity propagated from an end user through BTP into SAP;
- no exactly-once, globally ordered, complete distributed audit guarantee.

## Non-goals and explicit exclusions

- Implementing a central server or remote exporter in this slice.
- Implementing or fabricating a SAP BTP Audit Log Service adapter.
- Adding decorative production APIs merely to make the design look implemented.
- Weakening mutation fail-closed local audit semantics to improve central availability.
- Claiming central audit can prove intent, prevent malicious producers, or reconstruct events never captured.
- Treating connection usernames, bearer tokens, producer keys, or operating-system users as verified end-user principals.
- Treating compliance-control mapping as certification or legal advice.
