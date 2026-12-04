## Context

The official SAP `authObject.xsd` schema in the cached SAP Eclipse ADT plugin
`com.sap.adt.iam.suso_3.62.1.jar` defines root `suso:suso` as an
`adtcore:AdtMainObject` extension in namespace `http://www.sap.com/iam/suso`.
The plugin declares global workbench type `SUSO/B`, platform resource path
`wbobj/aps/iam/suso`, Atom category scheme `http://www.sap.com/aps/iam`, and
term `suso`, but it does not declare a public `adtResourceUriPath`. As with
PARA, the `wbobj` path is Eclipse AFF/server file-system mapping evidence, not
REST collection evidence. Bytecode evidence in the same plugin declares the
object document content type `application/vnd.sap.adt.suso1+xml`.

The schema's nested `content` object requires stable metadata including
`objectClassName` and an `authFields` collection whose entries carry `name`.
The existing abapGit SUSO serializer already maps stable name, description,
language, authorization field names, and object class metadata to
`TOBJ`/`TOBJT`. The established metadata-snapshot contract is the one used for
DOMA/DTEL/TTYP/MSAG/PARA: explicit component `metadata`, `exact: false`,
diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`, head-only materialization, and
fail-closed deleted/base behavior.

## Goals / Non-Goals

**Goals:**

- Generate typed SAP schema support for `authObject` through the existing XSD
  generator and expose a response-typed read-only contract/client endpoint.
- Load direct SUSO active metadata into a read-only ADK model.
- Emit explicit inexact metadata snapshots only for direct `R3TR/SUSO` rows.
- Materialize abapGit-native `.suso.xml` through the existing format plugin.
- Keep caveat provenance visible without storing object payload XML in `.adt`.

**Non-goals:**

- No other object type.
- No create/update/delete/import/activation/deserialization support.
- No immutable exactness or transport-boundary reconstruction.
- No invention of authorization-object function blocks, conversion exits,
  descriptions, or metadata absent from the ADT response.
- No raw ADT object payload in `.adt`.

## Decisions

### 1. Schema → contract → client layering is mandatory

`sap/authObject` is added as a target schema in the existing `adt-schemas`
ts-xsd configuration and regenerated. The contract imports the generated typed
schema through the central speci schema bridge and exposes only a read-only GET
operation with SAP's vendor content type
`application/vnd.sap.adt.suso1+xml`. The operation accepts a
discovery-validated dynamic collection href plus object name; it does not hide
or invent a static collection route. Compile-time response inference remains
contract-driven.

Discovery validation shared with PARA is extracted behind a narrow
service-layer seam. The resolver reads `/sap/bc/adt/discovery`, finds
collections whose Atom category scheme is exactly
`http://www.sap.com/aps/iam` and term exactly `suso`, requires one unambiguous
href, and validates that href as a server-relative absolute path under
`/sap/bc/adt/`. Query strings, fragments, backslashes, whitespace,
authority/protocol-relative forms, dot-segment traversal, encoded traversal,
and malformed encoding are rejected. Trailing slashes are trimmed before
exactly one lowercase, URI-encoded object-name segment is appended. Missing,
conflicting, or unsafe discovery evidence raises typed bounded unsupported
resolution before any object GET.

### 2. ADK SUSO is read-only and discovery-dependent

The ADK model is an `AdkMainObject` registered as `SUSO` without a static
registry endpoint. Loading delegates to the discovery-mediated client service,
validates identity/type and required stable metadata, and maps only repository
metadata present in the ADT evidence. That metadata includes core AdtMainObject
fields plus `authClass` from `content.objectClassName` and `fields` from
`content.authFields.authField[].name`. Optional fields remain absent when the
response omits them. No CRUD contract is wired and no static write helpers are
added; inherited lock/unlock/save/source/activation operations reject locally.

Because the public object URI is server-discovery-dependent, the model does not
advertise an object URI before a successful load. After load it exposes the
exact validated URI used for the object GET. Registry-level URI construction
returns no static SUSO URI rather than a fake route.

### 3. Snapshot eligibility is direct-row scoped

When the repository object is a direct `R3TR/SUSO` object and ADT metadata
exposes no source component or no immutable versions relation,
`buildTransportSourceManifest` emits one component entry with id `metadata`,
change kind `metadata-snapshot`, `exact: false`, no base or head source
reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

`SUSO` is eligible only when the original CTS row itself is a direct
`R3TR/SUSO` row naming the same object. Indirect, subtype, composite, or
evidence-missing rows do not enter the snapshot path and retain ordinary typed
unsupported/failure behavior. Deleted direct SUSO objects do not use the
active-head snapshot path because immutable metadata history and deletion
tombstones are not implemented.

### 4. Head checkout materializes through the format plugin

Head-mode flow treats only the typed `METADATA_SNAPSHOT_ACTIVE_HEAD` entry as
materializable despite `exact: false`. It loads the ADK SUSO object through the
existing flow dependency and calls `FormatPlugin.materialize` with an empty
explicit source map. The existing abapGit SUSO handler produces format-native
`.suso.xml` from name/description/language/object-class/field-name metadata.

Flow does not serialize raw ADT XML itself and does not write raw ADT metadata
or abapGit payload XML into `.adt`. Only the format-native repository file is
owned; `.adt` records path/hash, object identity, package path, and caveat
provenance. Descriptor source selections remain empty and snapshot descriptors
remain excluded from exact-head fast-path reuse.

### 5. Base and deleted modes fail closed

Base-mode checkout does not materialize SUSO metadata snapshots. Under the
ordinary fail-closed contract their inexactness raises `manifest_inexact`; with
explicit partial/index-on-inexact behavior they are omissions rather than
fabricated base state. Deleted direct rows are typed unsupported with the
existing deleted-source diagnostic.

## Risks / Trade-offs

- Active metadata can drift after transport release; `exact: false`, caveats,
  empty selections, and disabled fast-path reuse keep that visible.
- The wire fixture is minimal schema-valid evidence derived from the official
  SAP XSD/plugin shape, not a live SAP capture. It proves parser/contract shape
  but not live production behavior.
- `authObject.xsd` contains broader IAM editing payload than abapGit persists.
  Only object-class names and authorization field names needed by the existing
  serializer are mapped; unsupported optional wire fields remain unrepresented
  rather than fabricated.

## Verification Strategy

- Schema parse/build test with minimal official-schema-valid XML.
- Contract tests for method, dynamic-path casing/encoding, Accept header,
  response schema parsing, and compile-time response inference.
- Client service tests for exact discovery category matching, one-segment
  lowercase object-name encoding, href normalization, and fail-closed missing/
  ambiguous/unsafe discovery behavior before any object GET.
- ADK model tests for load behavior, post-load resolved URI, pre-load URI
  honesty, stable metadata mapping, auth-field extraction, optional-field
  absence, and local rejection of inherited write operations.
- Manifest tests for direct `R3TR/SUSO` snapshot classification, non-direct
  fail-closed behavior, and deleted fail-closed behavior.
- Flow tests for `.suso.xml` materialization, exact:false/caveat propagation,
  empty selections, `.adt` payload boundaries, refresh behavior, and base-mode
  fail-closed behavior.
