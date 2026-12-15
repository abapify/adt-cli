## ADDED Requirements

### Requirement: Offline control-plane contracts fail closed for unsupported input

The implementation SHALL provide offline validators for `control-plane-bundle/v1` and the first payload families required by the merged hosted operator control-plane design. Validators SHALL reject unknown contract major versions, malformed JSON-compatible data, unknown envelope fields under the strict v1 validation profile, contradictory required metadata, and payload families that do not match their declared generation references.

#### Scenario: Unknown bundle version is rejected

- **GIVEN** an artifact declares a control-plane bundle major version other than v1
- **WHEN** offline validation runs
- **THEN** validation fails with a stable unsupported-version error code
- **THEN** no payload is partially interpreted

#### Scenario: Malformed input is loud

- **GIVEN** input contains undefined values, functions, symbols, bigint values, cycles, non-finite numbers, non-plain objects, accessor properties, non-plain or sparse arrays, or custom properties on arrays
- **WHEN** canonical serialization or bundle validation is requested
- **THEN** the input is rejected loudly rather than silently stringified or partially accepted

#### Scenario: Missing v1 payload family is rejected

- **GIVEN** a strict v1 bundle omits any required control-plane payload family
- **WHEN** offline validation runs
- **THEN** validation fails closed rather than treating an absent control as neutral or green evidence

#### Scenario: Hollow quota or ceiling controls are rejected

- **GIVEN** a strict v1 quota or server-ceiling payload has no profiles, or a profile has no dimensions or ceilings
- **WHEN** offline validation runs
- **THEN** validation fails closed rather than treating an empty control set as neutral or green evidence

### Requirement: Strict v1 field validation is explicit and version-gated

Strict v1 offline validators SHALL reject unknown envelope and payload fields as a deliberate fail-closed authoring/validation posture. Forward-compatible additive fields SHALL NOT be silently ignored; they require an explicitly recognized contract revision or version gate before validators interpret or accept them. This is stricter than merely rejecting unknown major versions and is justified by the security-sensitive offline activation context.

#### Scenario: Additive unknown v1 field is not silently ignored

- **GIVEN** a bundle uses contract family v1 with an otherwise unknown additive field
- **WHEN** strict offline validation runs
- **THEN** validation fails loudly rather than partially interpreting the artifact
- **THEN** acceptance requires a recognized contract revision or version gate

### Requirement: Canonical digest and signature coverage are non-self-referential

The signed payload SHALL exclude top-level `canonicalDigest` and `signature`. SHA-256 digest and Ed25519 signature verification SHALL cover deterministic canonical UTF-8 serialization of that signed payload. Mutating any covered payload field SHALL invalidate verification.

#### Scenario: Mutated role payload invalidates verification

- **GIVEN** a valid signed bundle fixture
- **WHEN** a covered role-scope field is changed without re-signing
- **THEN** canonical digest validation fails
- **THEN** signature validation does not establish trust for the mutated artifact

#### Scenario: Metadata outside the signed payload cannot redefine coverage

- **GIVEN** a valid signed bundle fixture
- **WHEN** digest or signature metadata is inspected
- **THEN** the verified bytes are exactly the canonical signed payload excluding those metadata fields

### Requirement: v1 signature encoding is canonical and length-checked

v1 signature values SHALL be canonical padded base64 encodings of exactly 64 Ed25519 signature bytes. Base64url, malformed padding, truncated values, and wrong lengths SHALL fail closed.

#### Scenario: Wrong-length signature is rejected

- **GIVEN** a bundle carries a syntactically valid base64 value that does not decode to exactly 64 bytes
- **WHEN** signature validation runs
- **THEN** validation fails closed before cryptographic verification

### Requirement: Signature trust is externally anchored

Ed25519 bundle verification SHALL use trust anchors supplied explicitly to the validator. A bundle SHALL NOT become trusted merely because it carries or names a key or key id. Key-rotation continuity evidence MAY be represented in validation input and reports, but this phase SHALL NOT implement enrollment, key custody, or production rotation runtime.

#### Scenario: Self-named untrusted key fails closed

- **GIVEN** a bundle signature names a key id that is not present in validator trust anchors
- **WHEN** offline validation runs
- **THEN** validation fails closed with a stable untrusted-key error
- **THEN** key material or key identity inside the bundle is not promoted into an anchor

#### Scenario: Malformed configured anchors fail closed

- **GIVEN** validator input supplies malformed, non-Ed25519, or internally invalid trust-anchor material
- **WHEN** validation input is validated
- **THEN** validation fails closed before any trust decision can depend on that malformed input

#### Scenario: Rotation continuity remains evidence rather than custody runtime

- **GIVEN** validator input contains structured key-rotation continuity evidence
- **WHEN** validation reporting runs
- **THEN** the report can represent that evidence as unenforced or input-scoped evidence
- **THEN** the report does not claim enrollment, custody, or operator-approved rotation was implemented

### Requirement: Offline bundle-chain validation is monotonic and targeted

Bundle validation SHALL cover required envelope fields, immutable generation semantics, deployment/deployment-class selectors, issue/activation/expiry times, permitted offline windows, policy payload generation references, optional narrowing-only safe-baseline overlays, rollback target generation/digest pins, canonical digest, and signature metadata. Candidate generations SHALL be monotonic and SHALL NOT resurrect superseded generations.

#### Scenario: Downgrade is rejected

- **GIVEN** chain state records a higher observed bundle generation
- **WHEN** a lower-generation candidate bundle is validated for replacement
- **THEN** validation fails closed with a stable anti-downgrade error

#### Scenario: Conflicting same-generation payload is rejected

- **GIVEN** chain state records a digest for a generation
- **WHEN** another bundle claims the same generation with different signed content
- **THEN** validation fails closed because generations are immutable

#### Scenario: Rollback uses a new generation and exact pins

- **GIVEN** a candidate rollback bundle has a generation higher than the active bundle
- **WHEN** its payload generations or canonical payload digests do not match operator-supplied last-known-good pins
- **THEN** validation fails closed
- **THEN** validation does not reactivate or resurrect the superseded bundle generation

#### Scenario: Empty rollback pin set is rejected

- **GIVEN** a bundle declares rollback metadata
- **WHEN** it does not pin at least one payload generation and canonical digest pair
- **THEN** validation fails closed because the rollback target is not identifiable

#### Scenario: Selective rollback pins are rejected

- **GIVEN** operator-supplied last-known-good pins and bundle rollback metadata cover different payload-family sets
- **WHEN** rollback validation runs
- **THEN** validation fails closed because unused or selectively ignored rollback evidence is ambiguous

#### Scenario: Absent rollback metadata is not green evidence

- **GIVEN** a bundle does not declare rollback metadata
- **WHEN** validation succeeds
- **THEN** rollback pin validation is reported as unenforced rather than passed

#### Scenario: Wrong deployment target is rejected

- **GIVEN** validator input describes deployment identity, deployment class, or environment class
- **WHEN** a bundle selector does not match that target
- **THEN** validation fails closed without activating the bundle

#### Scenario: Missing chain evidence is not green anti-downgrade evidence

- **GIVEN** validator input has neither current nor highest-observed chain evidence
- **WHEN** a first-use bundle is validated offline
- **THEN** generation-chain validation is reported as unenforced rather than passed
- **THEN** contradictory current and highest-observed evidence is rejected before comparison

#### Scenario: Exhausted offline window is rejected

- **GIVEN** validator input supplies the last successful control-plane synchronization time
- **WHEN** validation time exceeds that synchronization time by more than the bundle offline-use window
- **THEN** validation fails closed
- **THEN** missing synchronization evidence is reported as unenforced rather than passed

### Requirement: Payload contracts preserve merged control-plane design facts

Payload validators SHALL preserve exact inventory identity and matching semantics, canonical principal identity, privileged-role evidence semantics, deterministic identity-bound pruning inputs, surface applicability, integer weighted costs, and distributed-bundle minimization required by the merged design.

#### Scenario: Unknown exact operation identity is rejected

- **GIVEN** a role or pruning rule names a surface operation or action absent from exact write-safety inventory
- **WHEN** payload validation runs
- **THEN** validation fails with a stable unknown-operation error

#### Scenario: Ambiguous exact operation identity is rejected

- **GIVEN** one surface operation and action tuple matches multiple distinct write-safety inventory entries
- **WHEN** role or pruning payload validation evaluates that exact operation reference
- **THEN** validation fails closed instead of selecting one matching inventory entry arbitrarily

#### Scenario: Invalid package constraint is rejected

- **GIVEN** a role scope uses an embedded wildcard, leading wildcard, or regular-expression-like package constraint
- **WHEN** payload validation runs
- **THEN** validation fails because only exact values or one trailing prefix wildcard are valid

#### Scenario: Mutation-risk operations require positive evidence semantics

- **GIVEN** an exact inventory operation classified as write, activation, transport mutation, destructive delete, or external side effects
- **WHEN** role contract validation evaluates the operation class
- **THEN** the contract exposes that positive matching role evidence is required rather than treating absence as neutral

#### Scenario: Revocation cannot precede assignment generation

- **GIVEN** a role assignment carries a revocation generation lower than its assignment generation
- **WHEN** identity contract validation runs
- **THEN** validation fails closed because revocation ordering is contradictory

#### Scenario: Transient quota exhaustion is not a pruning input

- **GIVEN** a dynamic pruning policy declares fingerprint or projection inputs
- **WHEN** the inputs include a transient quota-exhaustion value
- **THEN** validation fails closed

#### Scenario: Ambiguous composed profile precedence is rejected

- **GIVEN** one role scope composes multiple quota or server-ceiling profiles covering the same dimension
- **WHEN** cross-payload validation runs
- **THEN** validation fails closed because strict v1 does not define deterministic precedence for overlapping composed dimensions

#### Scenario: Validation policy cannot be silently empty

- **GIVEN** a validation policy declares no required gates or no allowed evidence classes
- **WHEN** payload validation runs
- **THEN** validation fails closed because the mandatory validation policy is inert

#### Scenario: Distributed bundle minimization is enforced

- **GIVEN** a bundle contains credential, armor-shaped private-key material (including malformed or embedded PEM/SSH2 headers), source-code, or arbitrary-tool-input shaped fields
- **WHEN** bundle validation runs
- **THEN** validation fails without echoing the sensitive value into the report

#### Scenario: Contradictory exact pruning projections are rejected

- **GIVEN** two pruning rules cover the same exact surface operation and action identity
- **WHEN** payload validation runs
- **THEN** validation fails closed because deterministic projection precedence cannot be established

#### Scenario: Audit minimization cannot be weakened silently

- **GIVEN** audit export omits a canonical minimum prohibited field class or enables export with no payload families
- **WHEN** payload validation runs
- **THEN** validation fails closed

#### Scenario: Duplicate weighted costs are rejected

- **GIVEN** two weighted-cost rows share the same inventory entry and dimension
- **WHEN** quota payload validation runs
- **THEN** validation fails closed as duplicate cost configuration

#### Scenario: Mutation cost cannot be assigned to a read operation

- **GIVEN** a weighted-cost row targets an inventory entry classified as read
- **WHEN** that row uses the mutation-dispatch dimension
- **THEN** quota payload validation fails closed

### Requirement: Validation reports are deterministic and truthful

Validation SHALL return structured `control-plane-validation/v1` reports with stable machine-readable codes, deterministic ordering, pass/fail/unenforced evidence classes, artifact/policy generations and digests, caller-supplied environment fingerprints, explicit non-claims, and no secrets or arbitrary input echo.

#### Scenario: Same validation inputs produce same report ordering

- **GIVEN** identical bundle and validator input
- **WHEN** validation runs repeatedly
- **THEN** report fields, check ordering, artifact digests, and failure codes are deterministic

#### Scenario: Unsupported runtime dimension is visibly unenforced

- **GIVEN** validation input states that a policy dimension or one of its declared surfaces is unsupported by the current runtime phase
- **WHEN** validation reporting runs
- **THEN** the report marks that dimension unenforced rather than green

#### Scenario: Failure reports do not echo unvalidated bundle identity

- **GIVEN** malformed or otherwise failing bundle input carries untrusted identity metadata
- **WHEN** a validation report is produced
- **THEN** subject identity fields appear only after successful structural and cryptographic validation
- **THEN** caller environment fingerprints appear only after validation input itself succeeds
- **THEN** bundle-controlled arbitrary claims or non-claims are rejected rather than echoed into reports

#### Scenario: Intentional disabled controls remain visible

- **GIVEN** signed policy intentionally disables a quota dimension or central audit export
- **WHEN** validation reporting runs
- **THEN** the report marks that control unenforced with stable operator-disabled evidence
- **THEN** the report does not treat intentional disablement as active quota or audit enforcement

#### Scenario: Offline evidence is not live-service evidence

- **GIVEN** an offline validation report
- **WHEN** evidence classes and non-claims are inspected
- **THEN** the report cannot truthfully claim live SAP, SAP BTP, XSUAA principal propagation, high availability, disaster recovery, compliance, certification, or production readiness

### Requirement: Phase boundary remains explicit

This implementation SHALL provide only offline contract types, validators, canonical fixtures/test helpers, and validation reports. It SHALL NOT implement CLI/MCP runtime wiring, enrollment, network synchronization, runtime bundle cache/activation, dynamic `tools/list` pruning, quota accounting, audit collection/export, SAP/BTP deployment, production operations, key custody, or live validation.

#### Scenario: Offline contracts require no credentials

- **GIVEN** no SAP, cloud, hosted-service, or BTP credentials exist
- **WHEN** unit tests exercise canonicalization, signature verification, payload validation, downgrade rejection, and report generation
- **THEN** all offline validation behavior can be tested locally with runtime-generated test-only keys

#### Scenario: Later runtime slices do not silently exist

- **GIVEN** this phase is complete
- **WHEN** repository behavior is inspected
- **THEN** no reader can truthfully infer that runtime bundle activation, dynamic pruning, central quota accounting, enrollment, audit export, or hosted operations have been implemented
