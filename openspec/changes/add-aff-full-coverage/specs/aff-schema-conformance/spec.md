# aff-schema-conformance

## ADDED Requirements

### Requirement: Official AFF schemas are vendored and pinned

The plugin SHALL ship the official `file-formats/{type}/{type}-v{n}.json`
schemas and `examples/` fixtures vendored at a recorded upstream SHA, with
a repeatable sync script. No schema lookup SHALL require network access at
build or test time.

#### Scenario: Schema re-sync is reproducible

- **GIVEN** a new upstream commit of SAP/abap-file-formats
- **WHEN** the sync script runs with the new SHA
- **THEN** vendored schemas and examples update deterministically and the
  recorded pin reflects the new SHA

#### Scenario: Upstream format change is isolated

- **WHEN** an upstream schema introduces an incompatible change under a new
  `formatVersion`
- **THEN** the existing pinned `v{n}` models and emitters remain
  unmodified, and the new version is added as a separate generated model

### Requirement: Emitted AFF JSON validates against the official schema

For every type emitting AFF JSON, a test SHALL validate output against the
vendored official schema for the emitted `formatVersion`.

#### Scenario: Golden fixture round-trip

- **GIVEN** a vendored upstream example for object type `T`
- **WHEN** the example is deserialized and re-serialized
- **THEN** the emitted `.json` validates against `T`'s vendored schema
- **THEN** the serialization preserves all schema-required fields

#### Scenario: Schema violation fails loudly

- **WHEN** a `toAffJson` mapper emits a document violating the schema
- **THEN** the type's conformance test fails with the ajv error details,
  not a silent drop

### Requirement: Coverage is measurable

A coverage target SHALL produce a machine-readable matrix over the
official catalog (`type × [handler-kind, support, versions, body-fields,
metadata-fixtures, companion-fixtures, schema-validation-evidence]`).

#### Scenario: Coverage regression is caught

- **WHEN** a covered type loses its schema-validation evidence or handler
  registration
- **THEN** `aff-coverage` fails and reports the regressed rows

### Requirement: Coverage distinguishes implementation kind from support

Dedicated implementation files SHALL NOT be treated as the support metric.
A schema-aware generic handler SHALL count as AFF round-trip support only
when every upstream root metadata example for that type survives the
production file-tree deserialize → ADK → registered-handler serialize path.
Rows without upstream examples SHALL remain explicitly unverified rather
than being counted as proven support.

#### Scenario: Implementation kind is not confused with support

- **WHEN** a wave2 generic type round-trips all upstream root metadata
  examples through the production file-tree → ADK → serialize path
- **THEN** the coverage matrix reports it as generic round-trip support
  even though no dedicated `objects/{type}.ts` file exists

### Requirement: Dedicated handlers prove production round-trip fidelity

A dedicated `objects/{type}.ts` handler SHALL count as dedicated support
only when every upstream root metadata example survives the production
file-tree deserialize → ADK → registered-handler serialize path. Emitted
metadata SHALL be schema-valid, recursively preserve every upstream field,
and preserve companion files. Other rows SHALL be partial, failing, or
unverified with concrete findings.

#### Scenario: Dedicated handler round-trip

- **GIVEN** a vendored upstream example and its companion files for a type
  with a dedicated handler
- **WHEN** the files are deserialized through the plugin file-tree → ADK
  path and the resulting object is serialized through the registered AFF
  handler
- **THEN** the emitted root metadata validates against the official schema
- **AND** every upstream metadata field is present with the same value
- **AND** every upstream companion file is present with equivalent content

#### Scenario: Dedicated regression is explicit

- **WHEN** a dedicated handler drops an upstream metadata field, emits
  schema-invalid JSON, loses a companion, or cannot construct a usable ADK
  object from the production deserialization path
- **THEN** the coverage row is partial or failing and reports the concrete
  example-level finding; it SHALL NOT be counted as proven dedicated support

#### Scenario: Round-trip evidence does not overclaim ADT semantics

- **WHEN** a type passes the production round-trip gate
- **THEN** the matrix treats it as file-format round-trip evidence only and does
  not infer ADT fetch/CRUD reachability or complete semantic coverage
