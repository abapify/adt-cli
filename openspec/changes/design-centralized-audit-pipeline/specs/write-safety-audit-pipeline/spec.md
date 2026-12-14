## ADDED Requirements

### Requirement: Versioned centralized audit pipeline architecture

The target audit architecture SHALL define separately versioned stages for producer events, local capture, export, central collection, integrity sealing, retention/archive, query/review, and downstream consumption. Public documentation SHALL distinguish implemented local JSONL audit behavior from future centralized stages.

#### Scenario: Reader can distinguish current implementation from target design

- **WHEN** an operator reads the audit architecture or security documentation
- **THEN** the operator can identify that the local `write-safety-audit/v1` JSONL sink exists today while central collection, tamper evidence, retention management, SIEM export, and external audit-service adapters are future work

#### Scenario: Pipeline stages remain separable

- **WHEN** the target design is implemented in phases
- **THEN** local capture, export, central ingest, integrity verification, retention, query, and SIEM consumption have separate contracts and failure ownership rather than being collapsed into one undefined audit service

### Requirement: Envelope contract and contract lineage

The target design SHALL define a versioned audit envelope carrying the exact producer event, event identity, invocation and activation correlation metadata, producer identity and sequence metadata, optional digests, emission metadata, bounded failure metadata, and centrally attached collector ingest metadata. Unknown major versions SHALL be rejected.

#### Scenario: Producer event remains comparable end to end

- **WHEN** a local event is exported and ingested by the central collector
- **THEN** the central evidence retains the original producer event schema version and fields while collector receipt, storage, and verification metadata are attached outside that event

#### Scenario: Unknown envelope version is rejected

- **WHEN** a consumer receives an envelope whose major schema version it does not implement
- **THEN** the consumer rejects or quarantines it loudly instead of dropping or partially interpreting it

#### Scenario: Collector metadata is not backfilled

- **WHEN** the collector assigns receipt, ingest-time, object-location, or verification metadata
- **THEN** that metadata remains outside the original producer event rather than rewriting it

### Requirement: Legacy local-event import boundary

Existing `write-safety-audit/v1` files lack envelope metadata. A future importer SHALL label importer-assigned bookkeeping separately from producer-emitted evidence and SHALL NOT fabricate missing event identity, activation identity, producer sequence, ordering, causality, completeness, deduplication, or chain verification.

#### Scenario: Imported legacy line is not upgraded into producer-chain evidence

- **WHEN** a future importer reads a pre-envelope local JSONL audit file
- **THEN** importer provenance may record source-file and offset metadata, but the imported evidence remains labeled as legacy and is not represented as producer-chain verified

#### Scenario: Missing activation identity is not invented

- **WHEN** a legacy event has no activation or producer sequence metadata
- **THEN** central storage leaves those producer facts unknown rather than assigning them retrospective producer semantics

### Requirement: Exact correlation semantics

The target design SHALL use distinct identifiers for invocation correlation, runtime activation, logical event identity, producer instance, audit stream, and producer sequence. Invocation correlation SHALL group evaluations for one invocation but SHALL NOT be an event uniqueness key. Activation identity SHALL NOT become user, session, or principal identity.

#### Scenario: Surface and effective evaluations are correlated but not collapsed

- **WHEN** one invocation emits an initial surface decision event and a later effective-transport decision event
- **THEN** both events share the invocation correlation identity, carry distinct evaluation-point semantics, and are not deduplicated as one event merely because the correlation identity matches

#### Scenario: Business retry does not silently reuse invocation identity

- **WHEN** a command, tool call, programmatic invocation, or future REST request is retried as a separate invocation
- **THEN** the retry receives invocation identity according to that surface's explicit invocation-boundary semantics rather than the pipeline inferring cross-process identity reuse

#### Scenario: Expanded invocations retain subject distinctions

- **WHEN** multiple exact invocations expanded from one command or tool call share invocation correlation identity
- **THEN** their object, package, transport, action, and evaluation-point fields remain distinct evidence

### Requirement: Distributed ordering and clock trust boundaries

The target design SHALL treat producer sequence as ordering evidence only within one producer instance and audit stream. It SHALL NOT claim total order across independent surfaces, processes, containers, or machines. Producer timestamps SHALL be local clock observations rather than trusted global ordering proof.

#### Scenario: Concurrent instances interleave events

- **WHEN** two independent MCP or CLI processes emit events at overlapping wall-clock times
- **THEN** central analysis does not infer a global causal order solely from timestamps and instead evaluates producer stream, sequence, ingest order, and correlation metadata separately

#### Scenario: Clock skew is visible rather than corrected silently

- **WHEN** a producer event timestamp differs substantially from collector ingest time
- **THEN** both values remain available according to their trust roles and the collector does not rewrite the producer timestamp

### Requirement: Retry, duplication, and activation de-duplication boundaries

Export delivery SHALL be designed as at-least-once. Redelivery SHALL preserve logical event and producer sequence identity. Central deduplication SHALL use structured tuple keys or canonical encoded equivalents, not ambiguous bare string concatenation.

#### Scenario: Export retry is idempotently recognized

- **WHEN** an exporter retries delivery of the same event after an uncertain acknowledgement
- **THEN** the redelivery preserves event and producer sequence identity so the collector can recognize exact duplication without deleting the original evidence metadata

### Requirement: Activation-scoped effective de-duplication boundaries

Activation-scoped effective de-duplication MAY suppress repeated evaluation of the same canonical materialized mutation inside one activation. It SHALL NOT suppress separate logical invocations, activations, transports, objects, or evaluation points.

#### Scenario: Same-activation network retry is locally deduplicated

- **WHEN** a network-level SAML reauthentication retry re-enters pre-dispatch hooks for the same canonical materialized mutation within one activation
- **THEN** activation-scoped de-duplication does not emit a second effective audit event

#### Scenario: Distinct effective evaluations are preserved

- **WHEN** two materialized mutations differ in object, transport, activation context, decision metadata, or invocation retry boundary
- **THEN** neither local activation-scoped de-duplication nor central deduplication collapses them merely because they share an invocation correlation id

### Requirement: Audit failure semantics and availability tradeoff

The target design SHALL preserve fail-closed local audit semantics for required mutation evidence. Deny outcomes SHALL remain denied when deny auditing fails. Central pipeline failures SHALL NOT retroactively invalidate mutations already admitted under local-capture mode. Strict central admission SHALL be explicit and operator-selected.

#### Scenario: Central collector outage does not silently weaken local evidence

- **WHEN** a mutation was admitted only after its required local audit write and the central collector later becomes unavailable
- **THEN** export failure creates retryable pipeline health evidence while the already admitted mutation is not represented as unaudited or automatically reversed

#### Scenario: Strict central admission is not implicit

- **WHEN** an operator wants mutation dispatch to require central collector acknowledgement
- **THEN** that behavior requires an explicitly configured future mode with documented availability impact rather than being assumed by the default design

#### Scenario: Gap marker does not fabricate missing evidence

- **WHEN** local audit capture fails and later recovers
- **THEN** any recovery or gap marker records only bounded observed failure metadata and does not reconstruct or claim the contents of events that were never captured

#### Scenario: Read availability is unchanged

- **WHEN** an ordinary unambiguous successful read-only operation is not selected for audit and the optional audit path is broken
- **THEN** the read operation remains available

### Requirement: Local capture durability boundary

The target design SHALL distinguish synchronous admission-write completion from crash durability. The implemented JSONL sink SHALL NOT be represented as fsynced, power-loss durable, or atomic across processes. Future durability claims SHALL be bound to exact implemented and tested mechanisms.

#### Scenario: Current append completion is not crash durability

- **WHEN** a required audit event has been synchronously appended but the process, filesystem, or machine then crashes before any future stronger durability boundary exists
- **THEN** the design does not claim the event survived that crash merely because the append call completed before mutation dispatch

#### Scenario: Future durability claims are mechanism-bound

- **WHEN** a future local spool, segment rotation, or exporter checkpoint claims crash durability
- **THEN** the claim identifies the exact flush, fsync, atomic-rename, and acknowledgement semantics implemented and tested rather than using unqualified durability language

### Requirement: Truthful principal provenance and privacy minimization

The target design SHALL preserve provenance-labeled principal metadata. Connection usernames SHALL NOT be promoted to verified end-user principals. CLI principal metadata SHALL remain omitted unless a trusted identity boundary exists. Producer, bearer, operating-system, and SAP connection identities SHALL NOT be treated as interchangeable end-user proof.

#### Scenario: Connection username is not promoted centrally

- **WHEN** an event contains only a connection username
- **THEN** central storage and query preserve its connection-metadata provenance and never reclassify it as verified end-user identity

#### Scenario: Pseudonymized views do not rewrite evidence

- **WHEN** an operator uses keyed pseudonyms for privacy-minimized review or indexing
- **THEN** the transformation applies to derived views or copies without silently editing canonical integrity-protected evidence, and documentation states that pseudonyms remain linkable while keying material exists

#### Scenario: MCP trusted identity remains evidence-bound

- **WHEN** MCP trusted transport identity is present
- **THEN** it is recorded only because the genuine trusted request-identity path supplied it, not because a deployment wishes it were end-user proof

### Requirement: Tamper-evidence layering and limits

The target design SHALL canonicalize evidence before digesting or signing it. Producer hash chains, signed batches, collector verification, immutable/WORM/object-lock retention, and external anchors SHALL be documented as separate layers with explicit trust limits rather than as proof of event truth or completeness.

#### Scenario: Hash-chain verification detects post-checkpoint modification

- **WHEN** an independently preserved chain head or signed checkpoint exists and an earlier canonical event is modified
- **THEN** verification detects a digest mismatch rather than accepting the modified evidence silently

#### Scenario: Mutable keyless chain is not overclaimed

- **WHEN** only a mutable local file contains both events and chain digests
- **THEN** documentation does not claim tamper-proofing because an attacker with sufficient write access could rewrite and recompute the chain

#### Scenario: Signatures have bounded meaning

- **WHEN** a batch signature verifies
- **THEN** the evidence supports only that whoever controlled the signing key signed that unmodified batch, not that the signer was uncompromised or that all events were captured

### Requirement: Retention, privacy, and lifecycle ownership

The target design SHALL separate hot indexed retention, immutable archive retention, downstream copies, rotation, deletion, backup propagation, and legal hold. Retention periods SHALL be operator policy rather than universal compliance values. Payloads and credentials SHALL remain outside audit evidence by construction.

#### Scenario: Retention choice is operator owned

- **WHEN** two deployments require different hot and archive retention periods
- **THEN** the design allows operator-defined schedules without labeling one repository-chosen period as compliance

#### Scenario: Immutable retention conflicts are disclosed

- **WHEN** evidence is stored under object-lock or WORM retention and a deletion request arrives before retention expiry
- **THEN** operator documentation distinguishes what can be deleted, what cannot be altered until expiry, and which downstream copies require separate handling

#### Scenario: Audit subjects are governed internal metadata

- **WHEN** object, package, or transport names appear in evidence
- **THEN** they are treated as audited internal inventory metadata subject to operator data governance rather than as secrets or as freely publishable data

### Requirement: Deliberate SIEM and export architecture

The target design SHALL use canonical newline-delimited JSON batches with a versioned manifest as the durable interchange substrate. Downstream adapters MAY translate batches to OTLP, RFC 5424 syslog, object storage, or deployment-specific SIEM formats while preserving canonical references and explicit backpressure, retry, duplicate, ordering, and truncation semantics.

#### Scenario: SIEM outage is outside default mutation admission

- **WHEN** a downstream SIEM adapter is unavailable after local mutation evidence has been captured and centrally retained
- **THEN** the adapter queues, retries, or fails health loudly without blocking already admitted mutations in local-capture mode

#### Scenario: Truncated legacy export is not silent evidence loss

- **WHEN** a syslog or SIEM adapter cannot represent a canonical field within size or schema limits
- **THEN** the adapter applies documented truncation or rejection semantics and preserves a reference to canonical evidence rather than presenting the truncated copy as complete original evidence

#### Scenario: Multi-instance ordering remains partial

- **WHEN** multiple deployment instances export concurrently
- **THEN** each instance uses a separate producer stream and the exporter does not claim cross-instance total ordering or exactly-once delivery

### Requirement: SAP BTP Audit Log Service boundary remains unvalidated

SAP BTP Audit Log Service SHALL be represented only as a future adapter boundary until official contract evidence and live-tenant validation exist. This change SHALL NOT invent service endpoints, schemas, authentication scopes, event categories, ordering, acknowledgement, retention/deletion, immutability, or compliance behavior.

#### Scenario: Unknown BTP field is not fabricated

- **WHEN** the current design cannot validate a BTP Audit Log Service request field or guarantee
- **THEN** the design omits that field or explicitly marks the behavior unvalidated rather than presenting inferred API details as fact

#### Scenario: Future adapter preserves canonical evidence references

- **WHEN** a validated future adapter exports an event or batch to an external audit service
- **THEN** it translates only documented fields, classifies acknowledgements according to validated behavior, and never silently drops unmappable events

#### Scenario: Future proposal records evidence class

- **WHEN** a future BTP adapter is proposed
- **THEN** it identifies official documentation version or date, mock contract evidence, credential requirements, and separately marked live-tenant validation before implementation claims are made

### Requirement: Compliance mapping without certification claims

Documentation MAY map target design controls to common expectations such as traceability, integrity, retention, access control, review, availability, privacy, and change control. Documentation SHALL NOT claim SOC 2, ISO/IEC 27001, GDPR, HIPAA, PCI, SAP certification, legal compliance, or audit sufficiency.

#### Scenario: Buyer sees residual ownership

- **WHEN** a buyer reads the compliance mapping
- **THEN** the buyer can distinguish repository-controlled design mechanisms from deployment-owned retention, access control, key custody, privacy, review, and evidence obligations

#### Scenario: External audit storage is not automatic compliance

- **WHEN** immutable storage or an external audit service is discussed
- **THEN** documentation does not infer certification or legal compliance merely from use of that storage or service

### Requirement: Truthful implementation phases and acceptance gates

The target design SHALL define phases for the existing local baseline, offline canonical/envelope/hash-chain verification, deployment-local export and reference central collection, retention/query/review and SIEM adapters, validated external audit-service adapters, and later hosted control-plane integration. Hosted control-plane work for `adt-wzqd.12` SHALL remain outside this slice.

#### Scenario: Offline-first verification is implementable without credentials

- **WHEN** phase one is later implemented
- **THEN** canonical serialization, envelope validation, hash-chain verification, duplicate detection, sequence-gap detection, and malformed-input rejection can be tested offline without cloud or SAP credentials

#### Scenario: Live BTP proof is not implied by design approval

- **WHEN** this design change is accepted
- **THEN** no reader can truthfully infer that a BTP adapter, central collector, SIEM integration, WORM deployment, or live tenant validation exists

#### Scenario: Deployment-dependent gates are labeled

- **WHEN** a phase requires object-lock, key management, SIEM interoperability, or a live external service
- **THEN** its acceptance gate states that emulator or unit evidence does not substitute for deployment-specific proof

### Requirement: Validation boundaries are explicit

The centralized audit design and public documentation SHALL state which claims are supported only by offline, unit, mock, emulator, integration, deployment-specific, or live-service evidence. No validation boundary SHALL be hidden by terms such as enterprise-ready, production-grade, tamper-proof, compliant, or exactly-once.

#### Scenario: Validation evidence is qualified

- **WHEN** audit pipeline documentation cites tests or validation
- **THEN** it identifies whether the evidence is unit, mock, emulator, integration, deployment-specific, or live-service validation and does not generalize one category into another

#### Scenario: Distributed completeness is not overclaimed

- **WHEN** the design discusses central audit completeness
- **THEN** it discloses that events never captured or delivered cannot be reconstructed and that exactly-once global ordering is not claimed
