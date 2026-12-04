## Context

The official SAP `setgetparameters.xsd` schema defines
`par:setGetParameter` as an `adtcore:AdtMainObject` extension. The cached SAP
Eclipse ADT plugin `com.sap.adt.setgetparameters_3.62.1.jar` declares global
workbench type `PARA/R`, resource path `wbobj/setgetparameters/parar`, no
inactive-version support, and an AFF object-type handler. Its bundled AFF schema
requires only `header.description` and `header.originalLanguage` for object
metadata; `userValue.value` is optional, and the AFF configuration marks
`userValue` readonly. This evidence supports treating `userValue` and
`currentValue` as user/session response state rather than repository payload.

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
`GET /sap/bc/adt/setgetparameters/parar/{name}` with SAP's vendor content type
`application/vnd.sap.adt.setgetparameters.v1+xml`. The aggregate ADT contract
exposes the module, so the typed client inherits it without bespoke HTTP code.

### 2. ADK PARA is read-only and strips session state

The ADK model is an `AdkMainObject` registered as `PARA` at endpoint
`setgetparameters/parar`. Loading validates identity/type and maps only stable
repository metadata such as name, type, description, language, master language,
responsible, master system, ABAP language version, and package reference.
`userValue` and `currentValue` are deliberately omitted from the ADK metadata
snapshot even when present in the wire response. No CRUD contract is wired and
no static write helpers are added.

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
- Contract tests for method, path casing/encoding, Accept header, response
  schema parsing, and compile-time response inference.
- ADK model tests for load behavior, URI, metadata mapping, and omission of
  `userValue`/`currentValue` from the repository snapshot.
- Manifest tests for direct `R3TR/PARA` snapshot classification, non-direct
  fail-closed behavior, and deleted fail-closed behavior.
- Flow tests for `.para.xml` materialization, exact:false/caveat propagation,
  empty selections, `.adt` payload boundaries, refresh behavior, and base-mode
  fail-closed behavior.
