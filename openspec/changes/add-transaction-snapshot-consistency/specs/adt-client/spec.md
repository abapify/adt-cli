## ADDED Requirements

### Requirement: Response-scoped successful-response evidence capture

The ADT client SHALL provide an internal AsyncLocalStorage-scoped mechanism for minimal successful-response evidence. Capture SHALL record only evidence existence and the raw `etag` value or its explicit absence. It SHALL NOT record bodies, credentials, cookies, authorization values, or unrelated sensitive headers. Concurrent scopes SHALL remain isolated.

#### Scenario: Concurrent captures remain isolated

- **GIVEN** two concurrent adapter requests run in separate evidence-capture scopes
- **WHEN** their successful responses complete in either order with different ETag headers
- **THEN** each scope contains only its own response evidence

#### Scenario: Nested pre-dispatch hook requests cannot overwrite source evidence

- **GIVEN** a source request whose pre-dispatch hook starts an auxiliary ADT request in the same async scope
- **WHEN** the auxiliary response carries a different ETag
- **THEN** the capture remains correlated to the original source request rather than the auxiliary request

#### Scenario: Nested plugin requests cannot overwrite source evidence

- **GIVEN** a source request whose awaited response plugin starts an auxiliary ADT request in the same async scope
- **WHEN** the auxiliary response carries a different ETag
- **THEN** the capture remains correlated to the original source request rather than the auxiliary request

#### Scenario: Absent capture is distinguishable from an absent ETag

- **GIVEN** a contract operation not executed through the ADT adapter capture seam
- **WHEN** its evidence scope completes
- **THEN** no capture is reported rather than a captured response with a missing ETag

### Requirement: Retry evidence describes the final successful response

Response evidence SHALL be captured only for the terminal successful non-SAML response of a logical adapter request. Intermediate HTTP responses consumed by the bounded automatic transient retry and intermediate SAML re-authentication challenge responses SHALL NOT be captured as evidence.

#### Scenario: Transient retry captures the final response

- **GIVEN** an eligible typed read first receives a retryable 429 or 503 response and then succeeds with an ETag
- **WHEN** response evidence is inspected
- **THEN** the evidence corresponds to the final successful response and contains no stale intermediate success evidence

#### Scenario: SAML retry captures the final non-SAML response

- **GIVEN** a logical request first receives a successful SAML HTML challenge response and re-authentication succeeds
- **WHEN** the retried request returns a non-SAML successful response with an ETag
- **THEN** the evidence corresponds to that final non-SAML response

### Requirement: Transaction metadata and source snapshot consistency evidence

`TransactionsService.getWithSource()` SHALL keep both reads independent and parallel while verifying snapshot consistency evidence before returning. It SHALL use the first exact source-relation metadata link, require usable SAP opaque ETag tokens and the expected `/source/main` href target, compare the tokens exactly, and fail closed for missing, malformed, unsafe, contradictory, or mismatched evidence. Tokens SHALL be non-empty and contain no whitespace, controls, or comma/list ambiguity.

#### Scenario: Matching evidence is returned

- **GIVEN** metadata whose first exact source-relation link has a valid href and ETag
- **AND** a source response whose valid ETag exactly matches that link ETag
- **WHEN** `getWithSource()` completes
- **THEN** the validated metadata and AFF source are returned together

#### Scenario: Reads remain parallel

- **WHEN** `getWithSource()` starts metadata and source reads
- **THEN** both reads may be in flight concurrently and the implementation does not serialize them to simulate atomicity

#### Scenario: First exact relation wins

- **GIVEN** metadata links containing a non-exact relation before an exact source relation and a second exact source relation later
- **WHEN** consistency evidence is selected
- **THEN** the first exact `http://www.sap.com/adt/relations/source` link is used and the later exact link does not override it

#### Scenario: Mismatched snapshots fail closed

- **GIVEN** valid metadata-link and source-response entity-tags that differ
- **WHEN** `getWithSource()` completes
- **THEN** it rejects with typed snapshot-mismatch evidence rather than returning mixed snapshots

#### Scenario: Missing response evidence fails closed

- **WHEN** the source response has no capture or lacks an ETag, or either required entity-tag is absent or unusable
- **THEN** `getWithSource()` rejects with typed missing/unverified-evidence failure

### Requirement: Transaction source-link href validation

Transaction consistency validation SHALL accept only href evidence resolving to the expected `/source/main` object resource through the documented server-relative, object-relative, or collection-relative forms. It SHALL reject external or network-path references, malformed encoding, unsafe characters, query/fragment components, traversal, resolution failures, and wrong targets.

#### Scenario: Accepted href forms resolve consistently

- **WHEN** the exact source-relation href is `source/main`, `./source/main`, `./<object>/source/main`, or the equivalent server-relative `/sap/bc/adt/.../<object>/source/main` path
- **THEN** href validation accepts it for the corresponding transaction object

#### Scenario: Encoded namespace object segment resolves consistently

- **GIVEN** a transaction object name containing namespace slashes encoded as one `%2F` object path segment
- **WHEN** collection-relative href evidence repeats that encoded object segment
- **THEN** href validation treats the decoded slashes as object-name data rather than traversal

#### Scenario: Object-relative source href remains deterministic for an object named SOURCE

- **WHEN** the object name is `SOURCE` and the exact source-relation href is `./source/main` or a percent-encoded equivalent
- **THEN** href validation resolves it as the object-relative source resource rather than a collection-relative repeated object segment

#### Scenario: External href is rejected

- **WHEN** the exact source-relation href has a scheme or network-path authority
- **THEN** `getWithSource()` rejects with typed invalid-source-link failure

#### Scenario: Wrong target is rejected

- **WHEN** the exact source-relation href is well-formed but resolves to a different object or non-source resource
- **THEN** `getWithSource()` rejects with typed invalid-source-link failure

### Requirement: Truthful transaction consistency boundary

Implementation documentation and public API comments SHALL describe equal ETags as snapshot consistency evidence only. They SHALL NOT claim transactional atomicity, distributed isolation, locking, activation consistency, or protection against every ABA race.

#### Scenario: Boundary is explicit

- **WHEN** a developer inspects the transaction consistency design or API documentation
- **THEN** it states that two independent GETs cannot prove transactional atomicity and equal ETags are consistency evidence only

### Requirement: Existing transaction validation failures remain distinct

Transaction consistency verification SHALL NOT replace or reclassify existing discovery-object validation failures or AFF shape validation failures.

#### Scenario: Invalid AFF remains an AFF error

- **GIVEN** a source response body that violates the transaction AFF contract
- **WHEN** `getWithSource()` rejects
- **THEN** the existing AFF validation error surface is preserved rather than reported as snapshot mismatch
