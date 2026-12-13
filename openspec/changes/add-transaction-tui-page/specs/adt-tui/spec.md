# Spec — ADT TUI Transaction Page

## ADDED Requirements

### Requirement: Service-backed transaction evidence seam

The TUI host API SHALL accept an optional narrow transaction read port equivalent to `TransactionsService.getWithSource()`. Embedders without the port SHALL retain generic behavior. The TUI SHALL NOT claim header or consistency evidence from the body-only generic `FetchFn`.

#### Scenario: CLI REPL wires the verified service port

- **WHEN** the CLI REPL starts with a v2 ADT client
- **THEN** normal hypermedia navigation continues to use the existing body-only fetch function
- **AND** transaction enrichment is wired to the client's bound `services.transactions.getWithSource` method

#### Scenario: embedder omits the transaction port

- **WHEN** a transaction-shaped metadata response is navigated without a transaction read port
- **THEN** the TUI renders the ordinary generic page
- **AND** it does not claim consistency-verified metadata/AFF snapshots

#### Scenario: service verification fails closed

- **WHEN** the transaction read port rejects because discovery, AFF shape, source-link evidence, or snapshot consistency evidence is absent or contradictory
- **THEN** navigation retains the ordinary raw response
- **AND** centralized selection uses the generic page rather than partial typed rendering

#### Scenario: pending service verification is bounded

- **WHEN** the transaction read port remains pending beyond the bounded enrichment wait
- **THEN** navigation retains the ordinary raw response rather than remaining blocked
- **AND** verified evidence that completes within the bound is still used for typed rendering

#### Scenario: source consistency link shape is required at the evidence boundary

- **WHEN** host-provided transaction evidence lacks an exact source-relation metadata link with non-empty href and ETag evidence
- **THEN** the TUI rejects it as unverified evidence even if the remaining metadata and AFF shapes are valid
- **AND** centralized selection uses the generic page

### Requirement: Evidence-based transaction activation and URL identity

Typed transaction activation SHALL be evidence-based rather than canonizing the static `/sap/bc/adt/transactions` projection. Activation SHALL require a plausible blue transaction document and a service object URI matching the navigated object resource. Namespace slashes SHALL remain inside one encoded segment. Control and subresource endpoints SHALL NOT become object names.

#### Scenario: discovery-mediated object URL activates typed rendering

- **WHEN** the navigated URL is the same object resource as the service-returned discovery-mediated `objectUri`
- **AND** the response hint is a blueSource document with nonblank object name and exact type `TRAN/T`
- **THEN** the verified service evidence is made available to synchronous page selection

#### Scenario: namespace object name remains one segment

- **WHEN** the object name is `/ZNS/TRAN` and the navigated object segment is `%2Fzns%2Ftran`
- **THEN** percent-decoding happens only after raw path segment splitting
- **AND** the object can activate typed rendering when the service canonical URI matches that single encoded segment

#### Scenario: source subresource does not activate as an object

- **WHEN** the navigated URL ends in `/source/main` or another path below the object resource
- **THEN** it does not match the service canonical object URI
- **AND** the TUI uses generic rendering for that subresource response

#### Scenario: query or fragment prevents canonical identity matching

- **WHEN** the navigated URL contains a query string or fragment
- **THEN** transaction enrichment evidence is not accepted for typed rendering
- **AND** the ordinary raw response remains available generically

#### Scenario: control-like object names require exact object identity

- **WHEN** a transaction is literally named `SOURCE` or `VALIDATION`
- **THEN** typed rendering is allowed only when the complete service canonical object URI matches the object URL itself
- **AND** child control paths of that object still do not render as the object page

### Requirement: Typed read-only dialog and report transaction rendering

When verified service evidence is available, the TUI SHALL render a read-only transaction page for `dialogTransaction` and `reportTransaction` payloads accepted by the narrow AFF v1 contract. Rendering SHALL be limited to parsed metadata, declared links, and modeled AFF fields. It SHALL NOT expose mutation actions or invent absent fields.

#### Scenario: dialog transaction renders validated evidence

- **WHEN** verified evidence contains a dialog transaction accepted by the narrow AFF v1 contract
- **THEN** the page renders object metadata, AFF description/language/family, dialog program target fields present in the AFF payload, and modeled UI attributes present in the AFF payload
- **AND** menu navigation exposes declared package/source/hypermedia links without write actions

#### Scenario: report transaction renders validated evidence

- **WHEN** verified evidence contains a report transaction accepted by the narrow AFF v1 contract
- **THEN** the page renders object metadata, AFF description/language/family, report target fields present in the AFF payload, and modeled UI attributes present in the AFF payload

#### Scenario: absent optional AFF fields are omitted

- **WHEN** validated dialog or report AFF data omits optional target or UI attributes
- **THEN** the corresponding rows are absent
- **AND** no placeholder values are invented

#### Scenario: consistency language remains narrow

- **WHEN** the typed transaction page presents trust evidence
- **THEN** it may state that the service-backed consistency-checked path was used
- **AND** it shall not claim transactional atomicity or live SAP validation

### Requirement: Unsupported or invalid transaction evidence falls back generically

OO, parameter, and variant transaction families SHALL fall back generically because their family-specific fields are outside the narrow AFF contract. Invalid AFF, malformed parsed metadata shape, mismatched identity, and missing verification evidence SHALL also fall back generically. Bodies rejected by the pre-existing parser remain navigation parse errors, never typed evidence. Raw-body fallback and declared hypermedia navigation SHALL remain available where the response was parsed.

#### Scenario: unsupported families do not receive partial typed trust

- **WHEN** verified AFF evidence has transaction type `ooTransaction`, `parameterTransaction`, or `variantTransaction`
- **THEN** centralized selection uses the generic page rather than rendering a transaction typed page

#### Scenario: invalid AFF enum values are rejected before rendering

- **WHEN** AFF evidence has an unknown transaction type or invalid modeled enum value
- **THEN** service validation rejects it
- **AND** the TUI does not render it as typed transaction evidence

#### Scenario: raw metadata fallback remains available

- **WHEN** typed evidence is unavailable or declined
- **THEN** the generic page continues to render the originally fetched raw body and extracted hypermedia links
- **AND** the existing raw-body action remains available

### Requirement: Bounded rendering and stable keys

Transaction detail rendering SHALL reuse the shared read-only metadata and adaptive bounded-window patterns. Repeated detail rows and menu items SHALL use stable identity-derived non-index keys rather than array indexes.

#### Scenario: long detail content is bounded

- **WHEN** the transaction detail row set exceeds the available viewport budget
- **THEN** the shared adaptive windowing behavior bounds visible rows without dropping the underlying evidence

#### Scenario: menu keys are stable

- **WHEN** package, source, or hypermedia menu entries are rendered
- **THEN** their keys are derived from stable resolved href identity rather than array indexes

### Requirement: Compatibility evidence reflects the activation boundary

Generated compatibility evidence SHALL distinguish evidence-activated transaction read support from static typed routes and from generic fallback. It SHALL disclose the service-verification and dialog/report-family boundaries and SHALL NOT treat the static `/sap/bc/adt/transactions` projection as canonical proof.

#### Scenario: transaction compatibility row is evidence-linked

- **WHEN** compatibility documentation is generated after the transaction page exists
- **THEN** the TRAN TUI read cell references the evidence-activated transaction implementation
- **AND** its summary states that typed rendering requires service-verified metadata/AFF evidence and is limited to dialog/report families
