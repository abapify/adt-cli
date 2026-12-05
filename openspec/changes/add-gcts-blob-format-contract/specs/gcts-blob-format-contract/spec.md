# gcts-blob-format-contract

## ADDED Requirements

### Requirement: gCTS blob files use a validated table-envelope reader

The `gcts-blob` contract package SHALL provide a typed reader for `.asx.json`
content whose top-level JSON value is an array of table-envelope entries.
Each entry SHALL contain a non-empty string `table` field and at least one
row-payload array supported by observed evidence (`data` or `nametab`). When
`data`, `nametab`, or `properties` is present, its value SHALL be an array
whose entries are JSON objects.

#### Scenario: Object blob envelope is accepted

- **GIVEN** `.asx.json` content shaped like the observed
  `objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json` evidence
- **WHEN** the content is parsed
- **THEN** the result contains ordered table entries for the represented
  tables
- **AND** each row remains a typed unknown-field object

#### Scenario: Nametab envelope is accepted

- **GIVEN** `.asx.json` content shaped like the observed
  `.gctsmetadata/nametabs/SEOCLASS.asx.json` evidence
- **WHEN** the content is parsed
- **THEN** the `nametab` rows and optional `properties` rows are preserved

### Requirement: Invalid envelopes fail closed

The reader SHALL reject malformed JSON, non-array top-level JSON, non-object
entries, missing or empty `table`, missing row payloads, non-array payloads,
and non-object rows. The reader SHALL report a contract error rather than
returning partial success.

#### Scenario: Malformed JSON is rejected

- **WHEN** the reader receives text that is not valid JSON
- **THEN** parsing fails with a gCTS blob contract error

#### Scenario: Missing table payload is rejected

- **GIVEN** a top-level array entry with a valid `table` but neither `data`
  nor `nametab`
- **WHEN** the content is parsed
- **THEN** parsing fails rather than treating the entry as empty

#### Scenario: Non-object row is rejected

- **GIVEN** a `data` array containing a scalar, array, or null row
- **WHEN** the content is parsed
- **THEN** parsing fails rather than dropping or coercing the row

### Requirement: Unknown evidence is preserved

The reader SHALL preserve unknown table names, unknown envelope-entry
fields, and unknown row fields exactly as parsed JSON data. It SHALL NOT
require a hard-coded list of SAP tables or row fields before accepting an
otherwise valid envelope.

#### Scenario: Unknown table and row fields survive parsing

- **GIVEN** a valid envelope containing an unknown table name and a row with
  fields not modeled by the package
- **WHEN** the content is parsed
- **THEN** the table name and all row fields are present in the result with
  their original JSON values

### Requirement: Evidence-backed paths are recognized conservatively

The package SHALL parse evidenced object blob paths containing
`objects/<TYPE>/<NAME>/`, distinguish root object artifacts from sub-object
artifacts, and parse `.gctsmetadata/nametabs/<TABLE>.asx.json` paths.
Unsupported or unrecognized paths SHALL return no parse result rather than
being guessed.

#### Scenario: Root object blob path is parsed

- **WHEN** the path `objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json` is parsed
- **THEN** the object type is `PROG`, the object name is `ZPROGRAM`, and the
  artifact is identified as the root object artifact

#### Scenario: Dynpro sub-object blob path is parsed

- **WHEN** the path `objects/PROG/ZPROGRAM/DYNP 1000.asx.json` is parsed
- **THEN** the owning object is `PROG/ZPROGRAM` and the artifact is
  identified as `DYNP` named `1000`

#### Scenario: Unrecognized object path is not guessed

- **WHEN** a path does not match the evidenced `.asx.json` object or nametab
  layout
- **THEN** the parser returns no parse result

### Requirement: The format plugin is honest about unsupported serialization

The `gcts-blob` format plugin skeleton SHALL expose an empty supported type
list until object-type-specific serialization mappings are implemented. Its
handler lookup SHALL return no handler, and materialization SHALL fail with
an explicit unsupported-format error. Documentation SHALL NOT claim ADT
fetch, CRUD, object serialization, import, export, or checkout support.

#### Scenario: No object type is supported

- **WHEN** a consumer inspects the `gcts-blob` plugin supported types
- **THEN** the list is empty
- **AND** handler lookup for every object type returns no handler

#### Scenario: Materialization fails closed

- **WHEN** a consumer attempts to materialize an object through the
  `gcts-blob` plugin
- **THEN** the operation fails explicitly as unsupported

### Requirement: AFF, `.adt`, and gCTS blob contracts remain distinct

The package and its documentation SHALL distinguish AFF
`<name>.<type>.json` object serialization, internal `.adt` metadata, and
gCTS database-blob `.asx.json` table envelopes. Implementing this reader
SHALL NOT change the canonical AFF plugin, its legacy `gcts` alias, or CLI
import/export wiring.

#### Scenario: Documentation names the contract boundary

- **WHEN** a user reads the package documentation
- **THEN** the documentation states that `.asx.json` database-blob support
  is a separate contract from AFF and `.adt`
- **AND** it states that serialization support is not implemented yet
