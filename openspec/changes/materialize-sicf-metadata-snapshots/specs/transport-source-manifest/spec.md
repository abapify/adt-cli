## ADDED Requirements

### Requirement: Direct HTTP-service snapshots are explicitly inexact

When a non-deleted loadable direct `R3TR/SICF` object exposes no source
component or immutable versions relation, the manifest SHALL emit one entry
with component `metadata`, change kind `metadata-snapshot`, `exact` false, no
base/head reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

The entry SHALL denote active-head-only inexact evidence. It SHALL NOT claim
immutable transport-boundary exactness or invent version provenance.

#### Scenario: Direct HTTP-service object has no source component

- **GIVEN** a transport contains a non-deleted direct `R3TR/SICF` object
- **AND** its ADT metadata is loadable but exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`
- **THEN** the entry has no base or head source reference

#### Scenario: HTTP-service metadata has no immutable versions relation

- **GIVEN** a transport contains a non-deleted direct `R3TR/SICF` object
- **AND** its ADT metadata exposes a source-like component without an immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`

### Requirement: SICF active metadata loading is discovery-mediated

Loading a direct `R3TR/SICF` object SHALL use ADT discovery, not a hardcoded
REST path or Eclipse AFF/platform `wbobj2` path. The resolver SHALL select the
collection with Atom category scheme exactly
`http://www.sap.com/adt/connectivity` and term exactly `http`, trim trailing
slashes from its validated href, and append the lowercase object name as one
URI-encoded path segment.

#### Scenario: Discovery provides a safe HTTP-service collection

- **GIVEN** ADT discovery contains exactly one collection with scheme `http://www.sap.com/adt/connectivity` and term `http`
- **AND** its href is a safe server-relative path under `/sap/bc/adt/`
- **WHEN** a direct `R3TR/SICF` object is loaded
- **THEN** the object GET uses that collection href plus one lowercase encoded object-name segment
- **THEN** the loaded model exposes the resolved object URI only after successful load

### Requirement: Unsafe or missing SICF discovery evidence fails closed

The resolver SHALL require one unambiguous collection href that is a
server-relative absolute path under `/sap/bc/adt/`. Missing or ambiguous
collections, query strings, fragments, backslashes, whitespace, authority or
protocol-relative forms, traversal, encoded traversal, and malformed encoding
SHALL raise typed unsupported resolution before any object GET. No active
metadata snapshot shall be fabricated from a guessed route.

#### Scenario: Discovery omits the HTTP-service collection

- **GIVEN** ADT discovery has no collection with scheme `http://www.sap.com/adt/connectivity` and term `http`
- **WHEN** a direct `R3TR/SICF` object is loaded
- **THEN** loading fails closed with typed unsupported resolution
- **THEN** no object GET is attempted and no metadata snapshot is created

#### Scenario: Discovery href is unsafe

- **GIVEN** the matching discovery collection href contains a query string, fragment, traversal, encoded traversal, backslash, whitespace, or authority/protocol-relative form
- **WHEN** a direct `R3TR/SICF` object is loaded
- **THEN** loading fails closed with typed unsupported resolution
- **THEN** no object GET is attempted and no metadata snapshot is created

### Requirement: SICF snapshot eligibility is limited to direct rows

`SICF` metadata-snapshot eligibility SHALL apply only when the original CTS
row is itself a direct `R3TR/SICF` row naming the same repository object.
Indirect, subtype, composite, or evidence-missing rows SHALL NOT enter the
active-head snapshot path and SHALL retain ordinary typed unsupported or
failure diagnostics.

#### Scenario: Non-direct HTTP-service row remains unsupported

- **GIVEN** a transport contains a non-direct row whose type or pgmid is not direct `R3TR/SICF`
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports the ordinary typed unsupported or resolution diagnostic without inventing ownership evidence

### Requirement: Deleted direct HTTP-service objects do not use active-head snapshots

When inventory marks a direct `R3TR/SICF` object as deleted, the manifest
SHALL NOT emit an active-head metadata snapshot. It SHALL remain a typed
unsupported omission with the existing deleted-source diagnostic because this
slice does not implement deletion tombstones for metadata-only objects.

#### Scenario: Deleted HTTP-service object remains unsupported

- **GIVEN** a transport inventory entry marks a direct `R3TR/SICF` object as deleted
- **AND** its metadata exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports an unsupported entry with `DELETED_SOURCE_BASE_UNAVAILABLE`

### Requirement: HTTP-service metadata mapping is evidence-bounded

The ADK metadata snapshot SHALL map only repository metadata present in the
ADT HTTP-service evidence. ICF service identity SHALL come from
`header_icf_name` (with `header_icfparguid` preserved when present), parent
from `header_parent`, URL from `header_canonicalurl`, description from
`text_shorttext` or evidenced `AdtMainObject` description, language from
`text_lang` or evidenced `AdtMainObject` language, and the single handler
subset from `handler_servicehandler`/`handler_serviceorder`.

#### Scenario: Evidenced fields preserve their source mapping

- **GIVEN** a direct `R3TR/SICF` ADT response contains the HTTP-service header, text, core, and handler attributes
- **WHEN** the object is loaded for manifest or checkout evidence
- **THEN** service identity, parent, URL, description, language, and the single handler are mapped from those evidenced fields
- **THEN** `header_icfparguid` is preserved when present

### Requirement: HTTP-service metadata omission is never invented

The implementation SHALL NOT invent ICF authentication, additional handlers,
OTR texts/uses, descriptions, or other fields absent from the response.
Undefined optional fields SHALL remain absent, and missing essential snapshot
fields SHALL fail closed rather than serialize invented empty values.

#### Scenario: Nested HTTP-service metadata is mapped without invention

- **GIVEN** a direct `R3TR/SICF` ADT response contains service name, description, language, canonical URL, parent, and one handler
- **AND** it omits optional authentication or OTR metadata
- **WHEN** the object is loaded for manifest or checkout evidence
- **THEN** the ADK metadata exposes exactly the evidenced stable subset
- **THEN** no authentication, additional handler, or OTR field is fabricated

#### Scenario: Missing essential HTTP-service metadata fails closed

- **GIVEN** a direct `R3TR/SICF` ADT response omits essential service identity, URL, language, description, or handler metadata
- **WHEN** the object is loaded for manifest or checkout evidence
- **THEN** loading fails closed with incomplete metadata
- **THEN** no empty abapGit payload values are invented
