# Design — Reconcile `adt ls` ENHO URI Mapping

## Evidence review

### Local serialized evidence

**abapGit upstream** (`abapGit/abapGit` commit `a7afdf3c11c97c0eef829902598b56ab57401f0d`):

- `src/objects/zcl_abapgit_object_enho.clas.abap` reads `TOOL` during deserialization and serializes through subtype-specific serializers selected by the enhancement tool (`cl_enh_tool_badi_impl=>tooltype`, `cl_enh_tool_hook_impl=>tooltype`, class/interface/function-group/Web Dynpro variants) at lines 27-69, 155-170, and 270-325.
- `src/objects/enh/zcl_abapgit_object_enho_hook.clas.abap` writes the runtime tool value into `<TOOL>` at lines 304-305; the BAdI serializer does the same at `zcl_abapgit_object_enho_badi.clas.abap` lines 127-128.
- Public repository examples confirm the serialized literals: `larshp/abapOpenReview` `src/zaor_review_closing.enho.xml` has `<TOOL>HOOK_IMPL</TOOL>` at line 5, and `SAP-samples/abap-alv-google-upload-sheet` `src/z_alv_oa2c_specifics.enho.xml` has `<TOOL>BADI_IMPL</TOOL>` at line 5.
- Therefore the filename subtype is not sufficient, but the sibling `<name>.enho.xml` file is the authoritative local abapGit metadata for at least `HOOK_IMPL` and `BADI_IMPL`. Hook source files use hash suffixes and are not object identity metadata.

**AFF upstream** (`SAP/abap-file-formats` commit `2972144db54e8e5e4d68bab63bbd8f8b6755f008`):

- `file-formats/enho/type/zif_aff_enho_v2.intf.abap` lines 9-19 tie `badiImplementation` to internal value `BADI_IMPL` and `sourceCodePlugin` to internal value `HOOK_IMPL`; the generated v2 schema serializes the public enum spellings `badiImplementation` and `sourceCodePlugin`.
- `file-formats/enho/README.md` lines 9 and 18-26 states that the current format covers only BAdI implementations and source-code plug-ins, and that `generalInformation.kind` determines which form is present.
- `file-formats/enho/type/zif_aff_enho_v1.intf.abap` lines 260-274 defines the current v1 root as format/header/general information plus BAdI implementations only. The v1 evidence is therefore bounded to `BADI_IMPL`; it is not evidence for hook/source plug-ins.
- The repository's pinned AFF submodule (`5ed949a4a6e07adc725ea53d1c7e3184bf274d56`) and its generated `enho-v1.ts` carry the older incompatible v1 shape with root `enhancementSpot` and required `referencedObjects`. Because repositories serialized with that schema generation can still be scanned by `adt ls`, that legacy BAdI-only v1 shape is also bounded evidence for `BADI_IMPL` when complete and non-contradictory.
- `file-formats/enho/examples/z_aff_example_enho_plugins.enho.json` and `z_aff_example_enho_v2.enho.json` demonstrate the exact v2 public shapes used for source plug-ins and BAdI implementations; `z_aff_example_enho.enho.json` demonstrates the BAdI-only v1 shape.
- `docs/specification.md` lines 18-27 establishes `<object_name>.<object_type>.json` as the AFF metadata file and bracket namespace filenames such as `(nmspc)cl_object` for `/NMSPC/CL_OBJECT`.
- `docs/decision-log/0001-json-version.md` records the accepted decision that JSON data carries root-level `formatVersion` rather than relying on a `$schema` URI; the upstream examples accordingly omit `$schema`.

### ADT subtype collection evidence

- `jfilak/sapcli` commit `35452ec612f5721e3490838b7cf0d9b92f0891e8`, `sap/adt/enhancement_implementation.py`, defines object type `ENHO/XHB` at collection `enhancements/enhoxhb` and writes `tool_type = 'BADI_IMPL'`.
- ARC-1 commit `f51a210d836ad8002e19ed4471e7478f9ce4afc7`, `src/adt/enhancements.ts`, routes `ENHO/XHB` to `enhoxhb`, `ENHO/XHH` to `enhoxhh`, and documents XHB as BAdI and XHH as source plug-ins. `docs/research/abap-types/types/enho.md` records live wire observations: BAdI implementations keep the `enhoxhb` payload on SAP_BASIS 758 and hook implementations keep `enhoxhh` metadata, positions, and source.
- This repository's `packages/adt-fixtures/src/fixtures/enhancements/enhoxhb/single.xml` independently has `adtcore:type="ENHO/XHB"` and `enho:toolType="BADI_IMPL"`. That fixture is marked shape-based/sanitized rather than a fresh live validation for this change.

### Evidence boundary and contradiction

The repository currently contains conflicting assumptions in the ADK/abapGit materialization path that associate BAdI containers with `ENHO/XHH`. Reconciling those contracts is explicitly outside this bead and is tracked as `adt-5i0o`. For `adt ls`, the stronger cross-project endpoint evidence above is used: `BADI_IMPL` maps to `ENHO/XHB`/`enhoxhb`; `HOOK_IMPL` maps to `ENHO/XHH`/`enhoxhh`.

No local evidence is used for class enhancements, interface enhancements, function-group enhancements, Web Dynpro enhancements, generic `ENHO/XH`, or future tool values. They fail closed because neither their serialized tool value nor a subtype-specific ADT collection mapping has been established in this investigation.

## Scanner behavior

1. Remove broad `enho` dispatch from the static type-to-collection map. `/sap/bc/adt/enhancements/enhobjects` is not emitted.
2. In abapGit scans, treat `<name>.enho.xml` as the object-identity metadata file. Parse it as XML and extract exactly one direct, unnamespaced `TOOL` element below exactly one abapGit `abapxml` `abap/values` envelope; malformed direct `TOOL` elements still count when determining whether exactly one exists, and duplicate envelope elements are contradictory evidence. Strip one UTF-8 BOM before strict parsing because upstream abapGit ENHO examples carry it; otherwise use `onWarningStopParsing` so recoverable XML parser warnings such as unquoted attributes do not produce accidental positive evidence. The implementation uses the same `@xmldom/xmldom` strict-parser primitive already used by the repository XML stack; the generated abapGit ENHO schema remains internal to the serialization plugin, and widening that plugin's public API or importing its self-registering root merely for one scalar fact would broaden this slice. No full enhancement-object parser is introduced. The existing generated schema parser currently rejects those upstream BOM-carrying examples; central parser handling is tracked as `adt-y52x` rather than being broadened into this CLI slice.
3. Detect AFF repositories from the AFF-required metadata shape (current root `formatVersion` or legacy `header.formatVersion`, plus `header`) in `src/**/*.json`, rather than requiring a `$schema` URI that upstream AFF data explicitly does not carry. Contradictory root and nested versions are not positive evidence; a present non-string version field is invalid evidence rather than an absent field, so it cannot activate the legacy nested-version fallback. In AFF scans, use one shared case-insensitive object-type extraction rule for metadata dispatch, then parse files whose object type normalizes to `enho` with a strict AST-preserving JSON parser: syntax errors, comments, trailing content/commas, and duplicate object keys are rejected before the document is converted to an ordinary object. Require a coherent format-version shape:
   - v2: `generalInformation.kind` exactly `sourceCodePlugin` or `badiImplementation`;
   - current v1: required format/header/general-information shape, with `enhancementSpot` evidence; because the v1 object model is BAdI-only, route to `enhoxhb`;
   - legacy v1: root `enhancementSpot` plus required `referencedObjects`, no `generalInformation`, and no v2-only kind sections; because that older v1 object model is also BAdI-only, route to `enhoxhb`.

   The structural checks are limited to subtype-critical schema facts: required kind-specific sections, required identity/enhancement-spot fields, array-vs-object shape for optional implementation lists, and absence of sections belonging to the opposite kind or of root legacy v1 markers in v2 documents. This is not a full AFF JSON Schema validation pass; the pinned AFF schema submodule does not yet carry the current ENHO v1/v2 schemas, so refreshing that pin and replacing these checks with schema-backed validation is tracked as `adt-qm2v`. Other versions, kinds, malformed JSON, and structurally incoherent metadata produce no object.

4. Build URIs only through explicit subtype branches:
   - `HOOK_IMPL`/`sourceCodePlugin` -> `/sap/bc/adt/enhancements/enhoxhh/{name}`;
   - `BADI_IMPL`/`badiImplementation`/AFF v1 -> `/sap/bc/adt/enhancements/enhoxhb/{name}`.
5. Unknown/unsupported evidence is fail-closed: omit the object from stdout/JSON and emit one deterministic stderr diagnostic naming the path and reason. Unreadable object metadata is distinguished from malformed metadata. Object-file scans use one shared bounded concurrency limit across traversal, while result ordering still follows directory entry order rather than completion order. This preserves the CLI stream contract while avoiding silent drops and reducing descriptor-exhaustion partial listings on large trees.
6. Names are normalized by format evidence before URI construction: abapGit `#ns#` becomes `/NS/`; AFF `(ns)` becomes `/NS/`. URI segments use `encodeURIComponent` after lower-casing, preserving the existing abapGit namespace behavior and applying the same canonical encoding consistently to AFF rows through one shared normalization/URI seam.
7. XSLT handling and all non-ENHO static mappings remain unchanged. ENHO ABAP source-sidecar files are not object identity rows and do not create duplicate objects. The abapGit sidecar family includes hook-specific hash suffixes such as `.enho.d773c878.abap` and class/main-source `.enho.abap` files; AFF uses `.enho.abap`. An orphaned sidecar without its readable format-specific metadata sibling produces the bounded missing/unreadable-metadata diagnostic.

## Alternatives considered

- **Map all ENHO to enhoxhh**: rejected because BAdI evidence is specifically `ENHO/XHB`/`enhoxhb`.
- **Keep enhobjects as fallback**: rejected because no discovery or upstream evidence for that collection was found; emitting it would be a guessed URI.
- **Fail the whole scan on one unknown ENHO**: rejected as unnecessarily disruptive for a listing command. Per-file omission plus diagnostics is bounded and preserves useful truthful output.
- **Implement all ENHO subtypes**: rejected. abapGit serializes additional tools, but this investigation did not prove corresponding ADT collection mappings for them.
