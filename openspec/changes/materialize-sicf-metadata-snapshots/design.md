## Context

The official SAP `contentData.xsd` schema in the cached SAP Eclipse ADT plugin
`com.sap.adt.conn.ucon.httpservices.http_3.62.1.jar` defines root `http:abap`
as an `adtcore:AdtMainObject` extension in namespace
`http://www.sap.com/uc_object_type_group/http/abapxml`. The generic object type
plugin declares global workbench type `HTTP`, platform resource path
`wbobj2/ucon/http`, Atom category scheme `http://www.sap.com/adt/connectivity`,
and term `http`, but it does not declare a public `adtResourceUriPath`. The
`wbobj2` path is Eclipse AFF/server file-system mapping evidence, not REST
collection evidence. Bytecode evidence declares the object document content
type `application/vnd.sap.adt.uconn.http.v1+xml`. Captured discovery evidence
exposes collection `/sap/bc/adt/ucon/httpservices` with that content type and
category.

The schema carries stable active metadata attributes including
`handler_servicehandler`, `handler_serviceorder`, `header_parent`,
`header_canonicalurl`, `header_icf_name`, `header_icfparguid`, `text_lang`, and
`text_shorttext`. The existing abapGit SICF serializer already maps stable ICF
service name, description, language, URL, parent, and handler metadata to
`ICFSERVICE`/`ICFDOCU`/`ICFHANDLER_TABLE`. The established metadata-snapshot
contract is explicit component `metadata`, `exact: false`, diagnostic
`METADATA_SNAPSHOT_ACTIVE_HEAD`, head-only materialization, and fail-closed
deleted/base behavior.

## Goals / Non-Goals

**Goals:**

- Generate typed SAP schema support for the HTTP-service content model through
  the existing XSD generator without colliding with the unrelated feature-toggle
  `contentData.xsd` schema.
- Expose a response-typed read-only contract/client endpoint whose collection is
  discovery-mediated.
- Load direct SICF active metadata into a read-only ADK model.
- Emit explicit inexact metadata snapshots only for direct `R3TR/SICF` rows.
- Materialize abapGit-native `.sicf.xml` through the existing format plugin.
- Keep caveat provenance visible without storing object payload XML in `.adt`.

**Non-goals:**

- No other object type, including TRAN or TOBJ.
- No create/update/delete/import/activation/deserialization support.
- No immutable exactness or transport-boundary reconstruction.
- No invention of ICF authentication, multiple handlers, OTR texts/uses, or
  metadata absent from the ADT response.
- No raw ADT object payload or abapGit payload duplication in `.adt`.

## Decisions

### 1. Schema → contract → client layering is mandatory

The official plugin XSD is copied unchanged in content but stored under the
non-colliding input name `sap/httpServiceContentData.xsd`; only its platform
schemaLocation is normalized by the established XSD normalization mechanism.
The schema is added as a target in the existing `adt-schemas` ts-xsd
configuration and regenerated. The contract imports the generated typed schema
through the central speci schema bridge and exposes only a read-only GET
operation with SAP's vendor content type
`application/vnd.sap.adt.uconn.http.v1+xml`. The operation accepts a
discovery-validated dynamic collection href plus object name; it does not hide
or invent a static collection route. Compile-time response inference remains
contract-driven.

The existing discovery validation seam is reused. The resolver reads
`/sap/bc/adt/discovery`, finds collections whose Atom category scheme is exactly
`http://www.sap.com/adt/connectivity` and term exactly `http`, requires one
unambiguous href, and validates that href as a server-relative absolute path
under `/sap/bc/adt/`. Query strings, fragments, backslashes, whitespace,
authority/protocol-relative forms, dot-segment traversal, encoded traversal,
and malformed encoding are rejected. Trailing slashes are trimmed before exactly
one lowercase, URI-encoded object-name segment is appended. Missing,
conflicting, or unsafe discovery evidence raises typed bounded unsupported
resolution before any object GET.

### 2. ADK SICF is read-only and discovery-dependent

The ADK model is an `AdkMainObject` registered for direct `SICF` repository
rows without a static registry endpoint. Loading delegates to the
discovery-mediated client service, validates identity/type and required stable
metadata, and maps only repository metadata present in the ADT evidence. That
metadata includes core AdtMainObject fields plus ICF service name from
`header_icf_name`, parent from `header_parent`, canonical URL from
`header_canonicalurl`, language from `text_lang` with AdtMainObject language as
fallback only when present, description from `text_shorttext` with
AdtMainObject description as fallback only when present, and one handler/order
from `handler_servicehandler`/`handler_serviceorder`. Optional wire fields
remain absent when the response omits them. Essential fields needed for the
snapshot subset must be present and non-empty; otherwise loading fails closed
rather than allowing the serializer to emit invented empty values. No CRUD
contract is wired and no static write helpers are added; inherited
lock/unlock/save/source/activation operations reject locally.

Because the public object URI is server-discovery-dependent, the model does not
advertise an object URI before a successful load. After load it exposes the
exact validated URI used for the object GET. Registry-level URI construction
returns no static SICF URI rather than a fake route.

### 3. Snapshot eligibility is direct-row scoped

When the repository object is a direct `R3TR/SICF` object and ADT metadata
exposes no source component or no immutable versions relation,
`buildTransportSourceManifest` emits one component entry with id `metadata`,
change kind `metadata-snapshot`, `exact: false`, no base or head source
reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

`SICF` is eligible only when the original CTS row itself is a direct
`R3TR/SICF` row naming the same object. Indirect, subtype, composite, or
evidence-missing rows do not enter the snapshot path and retain ordinary typed
unsupported/failure behavior. Deleted direct SICF objects do not use the
active-head snapshot path because immutable metadata history and deletion
tombstones are not implemented.

### 4. Head checkout materializes through the format plugin

Head-mode flow treats only the typed `METADATA_SNAPSHOT_ACTIVE_HEAD` entry as
materializable despite `exact: false`. It loads the ADK SICF object through the
existing flow dependency and calls `FormatPlugin.materialize` with an empty
explicit source map. The existing abapGit SICF handler produces format-native
`.sicf.xml` from evidenced service name/description/language/URL/parent and a
single handler/order metadata subset.

Flow does not serialize raw ADT XML itself and does not write raw ADT metadata
or abapGit payload XML into `.adt`. Only the format-native repository file is
owned; `.adt` records path/hash, object identity, package path, and caveat
provenance. Descriptor source selections remain empty and snapshot descriptors
remain excluded from exact-head fast-path reuse.

### 5. Base and deleted modes fail closed

Base-mode checkout does not materialize SICF metadata snapshots. Under the
ordinary fail-closed contract their inexactness raises `manifest_inexact`; with
explicit partial/index-on-inexact behavior they are omissions rather than
fabricated base state. Deleted direct rows are typed unsupported with the
existing deleted-source diagnostic.

## Risks / Trade-offs

- Active metadata can drift after transport release; `exact: false`, caveats,
  empty selections, and disabled fast-path reuse keep that visible.
- The wire fixture is minimal schema-valid evidence derived from the official
  SAP XSD/plugin shape plus captured endpoint metadata, not a live object GET
  capture. It proves parser/contract shape but not live production object
  naming behavior.
- The ADT HTTP-service schema contains broader UCON/ICF editing metadata than
  abapGit persists. Only the evidenced stable subset needed by the existing
  serializer is mapped; unsupported optional wire fields remain unrepresented
  rather than fabricated.

## Verification Strategy

- Schema parse/build test with minimal official-schema-valid XML.
- Contract tests for method, dynamic-path casing/encoding, Accept header,
  response schema parsing, and compile-time response inference.
- Client service tests for exact discovery category matching, one-segment
  lowercase object-name encoding, href normalization, and fail-closed missing/
  ambiguous/unsafe discovery behavior before any object GET.
- ADK model tests for load behavior, post-load resolved URI, pre-load URI
  honesty, stable metadata mapping, optional-field absence, essential-field
  fail-closed validation, and local rejection of inherited write operations.
- Manifest tests for direct `R3TR/SICF` snapshot classification, non-direct
  fail-closed behavior, and deleted fail-closed behavior.
- Flow tests for `.sicf.xml` materialization, exact:false/caveat propagation,
  empty selections, `.adt` payload boundaries, refresh behavior, and base-mode
  fail-closed behavior.
