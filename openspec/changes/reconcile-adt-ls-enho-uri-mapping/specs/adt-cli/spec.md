# Spec — `adt ls` ENHO URI Mapping

## ADDED Requirements

### Requirement: evidenced abapGit ENHO subtype URI generation

When scanning an abapGit repository, `adt ls` SHALL use `<name>.enho.xml` metadata as the ENHO object-identity evidence and SHALL generate a subtype-specific ADT URI only when the metadata contains exactly one direct `TOOL` value with a verified mapping. `HOOK_IMPL` SHALL map to `/sap/bc/adt/enhancements/enhoxhh/{name}` and `BADI_IMPL` SHALL map to `/sap/bc/adt/enhancements/enhoxhb/{name}`. The command SHALL NOT emit `/sap/bc/adt/enhancements/enhobjects` for ENHO.

#### Scenario: abapGit hook implementation evidence

- **WHEN** an abapGit `<name>.enho.xml` file is well-formed and its direct `TOOL` value is `HOOK_IMPL`
- **THEN** the scan emits one ENHO object URI below `/sap/bc/adt/enhancements/enhoxhh`
- **AND** the object path identifies the `.enho.xml` metadata file

#### Scenario: abapGit BAdI implementation evidence

- **WHEN** an abapGit `<name>.enho.xml` file is well-formed and its direct `TOOL` value is `BADI_IMPL`
- **THEN** the scan emits one ENHO object URI below `/sap/bc/adt/enhancements/enhoxhb`
- **AND** no `enhobjects` URI is emitted

### Requirement: AFF format recognition from AFF metadata evidence

When deciding whether a repository uses AFF, `adt ls` SHALL recognize AFF metadata through required root `formatVersion` and `header` fields and SHALL NOT require a `$schema` URI.

#### Scenario: AFF metadata without a schema URI

- **WHEN** a repository has no abapGit marker and contains an AFF object JSON document with root `formatVersion` and `header` but no `$schema` URI
- **THEN** `adt ls` scans it as an AFF repository

### Requirement: evidenced AFF ENHO subtype URI generation

When scanning an AFF repository, `adt ls` SHALL derive ENHO subtype evidence only from `<name>.enho.json`. AFF v2 `sourceCodePlugin` SHALL map to `enhoxhh`; AFF v2 `badiImplementation` and coherent BAdI-only AFF v1 metadata SHALL map to `enhoxhb`. Coherent AFF v1 evidence includes both the current `generalInformation.enhancementSpot` shape and the legacy root `enhancementSpot` plus `referencedObjects` shape.

#### Scenario: AFF v2 source-code plug-in evidence

- **WHEN** an AFF `<name>.enho.json` file has format version `2` and `generalInformation.kind` equal to `sourceCodePlugin`
- **THEN** the scan emits one ENHO object URI below `/sap/bc/adt/enhancements/enhoxhh`

#### Scenario: AFF v2 BAdI implementation evidence

- **WHEN** an AFF `<name>.enho.json` file has format version `2` and `generalInformation.kind` equal to `badiImplementation`
- **THEN** the scan emits one ENHO object URI below `/sap/bc/adt/enhancements/enhoxhb`

#### Scenario: AFF v1 bounded BAdI evidence

- **WHEN** an AFF `<name>.enho.json` file has the coherent current format-version-1 BAdI-only metadata shape using `generalInformation.enhancementSpot`
- **THEN** the scan emits one ENHO object URI below `/sap/bc/adt/enhancements/enhoxhb`

#### Scenario: legacy AFF v1 bounded BAdI evidence

- **WHEN** an AFF `<name>.enho.json` file has the coherent legacy format-version-1 BAdI-only metadata shape using root `enhancementSpot` and `referencedObjects`
- **THEN** the scan emits one ENHO object URI below `/sap/bc/adt/enhancements/enhoxhb`

### Requirement: unknown ENHO subtype evidence fails closed

`adt ls` SHALL NOT infer an ENHO subtype from a filename, source sidecar, object family convention, or unverified tool value. Missing metadata, malformed XML or JSON, missing subtype fields, duplicate subtype fields, unsupported tools or kinds, unsupported AFF format versions, and structurally incoherent metadata SHALL be omitted from the object payload and reported as deterministic diagnostics on stderr.

#### Scenario: unsupported abapGit tool

- **WHEN** abapGit ENHO metadata has a direct `TOOL` value other than `HOOK_IMPL` or `BADI_IMPL`
- **THEN** that ENHO file is omitted from stdout and JSON output
- **AND** stderr includes a diagnostic identifying the file and unsupported subtype evidence

#### Scenario: malformed local metadata

- **WHEN** an abapGit `.enho.xml` file is malformed XML or an AFF `.enho.json` file is malformed JSON
- **THEN** that ENHO file is omitted from stdout and JSON output
- **AND** stderr includes a diagnostic identifying the file and malformed metadata

#### Scenario: missing subtype evidence

- **WHEN** ENHO metadata is well-formed but lacks the required subtype evidence
- **THEN** that ENHO file is omitted from stdout and JSON output
- **AND** stderr includes a diagnostic identifying the file and missing subtype evidence

#### Scenario: orphaned ENHO source sidecar

- **WHEN** an ENHO ABAP source sidecar (for example abapGit `.enho.<hash>.abap` or AFF `.enho.abap`) exists without its sibling `.enho.xml` or `.enho.json` object metadata file
- **THEN** no ENHO object is emitted for that sidecar
- **AND** stderr includes a diagnostic identifying the sidecar and missing or unreadable object metadata

### Requirement: canonical namespace encoding for scanned object names

For scanned objects, `adt ls` SHALL preserve the existing object identity normalization while encoding the object-name URI segment. abapGit `#ns#` filename separators SHALL represent `/NS/` namespace separators, AFF `(ns)` filename prefixes SHALL represent `/NS/` namespace separators, and `/` in the object name SHALL be percent-encoded in the URI segment.

#### Scenario: namespaced abapGit ENHO object

- **WHEN** an evidenced abapGit ENHO metadata filename uses `#ns#` for a namespace
- **THEN** the JSON object name uses `/NS/` separators
- **AND** the emitted URI percent-encodes those separators in the final object-name segment

#### Scenario: namespaced AFF non-ENHO object

- **WHEN** an AFF non-ENHO metadata filename uses `(ns)` for a leading namespace
- **THEN** the JSON object name uses `/NS/` separators
- **AND** the emitted URI percent-encodes those separators in the final object-name segment

### Requirement: non-ENHO scan behavior remains stable

The ENHO subtype reconciliation SHALL NOT change existing non-ENHO static collection mappings, XSLT metadata recognition, or XSLT metadata/source deduplication behavior.

#### Scenario: XSLT regression

- **WHEN** an abapGit repository contains XSLT metadata and serialized source files
- **THEN** `adt ls` continues to emit the XSLT metadata object once below `/sap/bc/adt/xslt/transformations`
