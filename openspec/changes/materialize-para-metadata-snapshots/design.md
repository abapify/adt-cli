## Context

The official SAP `setgetparameters.xsd` schema defines
`par:setGetParameter` as an `adtcore:AdtMainObject` extension. The cached SAP
Eclipse ADT plugin `com.sap.adt.setgetparameters_3.62.1.jar` declares global
workbench type `PARA/R`, platform resource path
`wbobj/setgetparameters/parar`, Atom category scheme
`http://www.sap.com/wbobj/setgetparameters`, and term `parar`, but it does not
declare a public `adtResourceUriPath`. The `wbobj` path is Eclipse AFF/server
file-system mapping evidence, not REST collection evidence. Decompilation of
`com.sap.adt.blues.core_3.62.1.jar`'s `BlueObjectTypeUtil.getUriFromObjTypeInfo`
shows the authoritative client algorithm: query ADT discovery for the resource
whose Atom category scheme and term match the object type, then append the
lowercase object name as one path segment. PARA loading therefore must be
discovery-mediated and fail closed rather than guess a collection href.

The plugin declares no inactive-version support and an AFF object-type handler.
Its bundled AFF schema requires only `header.description` and
`header.originalLanguage` for object metadata; `userValue.value` is optional,
and the AFF configuration marks `userValue` readonly. This evidence supports
treating `userValue` and `currentValue` as user/session response state rather
than repository payload.

The existing abapGit PARA serializer already maps stable name, description, and
language metadata to `TPARA`/`TPARAT`. The established metadata-snapshot
contract is the same one used for DOMA/DTEL/TTYP/MSAG: explicit component
`metadata`, `exact: false`, diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`, head-only
materialization, and fail-closed deleted/base behavior.

## Goals / Non-Goals

**Goals:**

- Generate typed SAP schema support for `setgetparameters` through the existing
  XSD generator and expose a response-typed read-only contract/client endpoint.
- Load direct PARA active metadata into a read-only ADK model.
- Emit explicit inexact metadata snapshots only for direct `R3TR/PARA` rows.
- Materialize abapGit-native `.para.xml` through the existing format plugin.
- Keep caveat provenance visible without storing object payload XML in `.adt`.

**Non-goals:**

- No other object type.
- No create/update/delete/import/activation/deserialization support.
- No immutable exactness or transport-boundary reconstruction.
- No serialization of `userValue`/`currentValue` as repository state.
- No raw ADT object payload in `.adt`.

## Decisions

### 1. Schema → contract → client layering is mandatory

`sap/setgetparameters` is added as a target schema in the existing
`adt-schemas` ts-xsd configuration and regenerated. The contract imports the
generated typed schema through the central speci schema bridge and exposes only
a read-only GET operation with SAP's vendor content type
`application/vnd.sap.adt.setgetparameters.v1+xml`. The operation accepts a
discovery-validated dynamic collection href plus object name; it does not hide
or invent a static collection route. Compile-time response inference remains
contract-driven.

A narrow `adt-client` service owns resolution. It reads
`/sap/bc/adt/discovery`, finds collections whose Atom category scheme is
exactly `http://www.sap.com/wbobj/setgetparameters` and term exactly `parar`,
requires one unambiguous href, and validates that href as a server-relative
absolute path under `/sap/bc/adt/`. Query strings, fragments, backslashes,
whitespace, authority/protocol-relative forms, dot-segment traversal, encoded
traversal, and malformed encoding are rejected. Trailing slashes are trimmed
before exactly one lowercase, URI-encoded object-name segment is appended. If
discovery lacks the collection, exposes conflicting collections, or provides an
unsafe href, the service raises a typed unsupported-resolution error before any
object GET. The aggregate client exposes this service while preserving the
typed low-level contract for advanced consumers.

### 2. ADK PARA is read-only, discovery-dependent, and strips session state

The ADK model is an `AdkMainObject` registered as `PARA` without a static
registry endpoint. Loading delegates to the discovery-mediated client service,
validates identity/type, and maps only stable repository metadata such as name,
type, description, language, master language, responsible, master system, ABAP
language version, and package reference. `userValue` and `currentValue` are
deliberately omitted from the ADK metadata snapshot even when present in the
wire response. No CRUD contract is wired and no static write helpers are added.

Because the public object URI is server-discovery-dependent, the model does not
advertise an object URI before a successful load. After load it exposes the
exact validated URI used for the object GET. Registry-level URI construction
returns no static PARA URI rather than a fake route.

### 3. Snapshot eligibility is direct-row scoped

When the repository object is a direct `R3TR/PARA` object and ADT metadata
exposes no source component or no immutable versions relation,
`buildTransportSourceManifest` emits one component entry with id `metadata`,
change kind `metadata-snapshot`, `exact: false`, no base or head source
reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

The PARA policy is narrower than the existing owner-resolved MSAG policy:
`PARA` is eligible only when the original CTS row itself is a direct
`R3TR/PARA` row naming the same object. Indirect, subtype, composite, or
evidence-missing rows do not enter the snapshot path and retain ordinary typed
unsupported/failure behavior. Deleted direct PARA objects do not use the
active-head snapshot path because immutable metadata history and deletion
tombstones are not implemented.

### 4. Head checkout materializes through the format plugin

Head-mode flow treats only the typed `METADATA_SNAPSHOT_ACTIVE_HEAD` entry as
materializable despite `exact: false`. It loads the ADK PARA object through the
existing flow dependency and calls `FormatPlugin.materialize` with an empty
explicit source map. The existing abapGit PARA handler produces format-native
`.para.xml` from name/description/language metadata.

Flow does not serialize raw ADT XML itself and does not write raw ADT metadata
or abapGit payload XML into `.adt`. Only the format-native repository file is
owned; `.adt` records path/hash, object identity, package path, and caveat
provenance. Descriptor source selections remain empty and snapshot descriptors
remain excluded from exact-head fast-path reuse.

### 5. Base and deleted modes fail closed

Base-mode checkout does not materialize PARA metadata snapshots. Under the
ordinary fail-closed contract their inexactness raises `manifest_inexact`; with
explicit partial/index-on-inexact behavior they are omissions rather than
fabricated base state. Deleted direct rows are typed unsupported with the
existing deleted-source diagnostic.

## Risks / Trade-offs

- Active metadata can drift after transport release; `exact: false`, caveats,
  empty selections, and disabled fast-path reuse keep that visible.
- The wire fixture is minimal schema-valid evidence derived from the official
  SAP XSD/plugin shape, not a live SAP capture. This is enough for parser and
  contract shape validation but not production-behavior proof.
- `userValue`/`currentValue` are treated as session state based on optional/
  readonly AFF evidence and their names/semantics. They are parsed by the typed
  wire schema when present but deliberately dropped at the ADK boundary.

## Verification Strategy

- Schema parse/build test with minimal official-schema-valid XML.
- Contract tests for method, dynamic-path casing/encoding, Accept header,
  response schema parsing, and compile-time response inference.
- Client service tests for exact discovery category matching, one-segment
  lowercase object-name encoding, href normalization, and fail-closed missing/
  ambiguous/unsafe discovery behavior before any object GET.
- ADK model tests for load behavior, post-load resolved URI, pre-load URI
  honesty, metadata mapping, and omission of `userValue`/`currentValue` from
  the repository snapshot.
- Manifest tests for direct `R3TR/PARA` snapshot classification, non-direct
  fail-closed behavior, and deleted fail-closed behavior.
- Flow tests for `.para.xml` materialization, exact:false/caveat propagation,
  empty selections, `.adt` payload boundaries, refresh behavior, and base-mode
  fail-closed behavior.
