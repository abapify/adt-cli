# Design — AFF Full Coverage

## Package placement

AFF lives in **`packages/adt-plugin-gcts`** — the existing gCTS/AFF format
plugin, peer of `adt-plugin-abapgit`. gCTS and AFF share the same on-disk
layout (JSON metadata, `(ns)` folder convention); abapGit's legacy XML is
a different format and stays in its own plugin. Cross-plugin sharing goes
through `@abapify/adt-plugin` contracts + `@abapify/adk` data, never
through handler reuse across the format boundary.

## Current state (measured, not estimated)

| Metric                                                    | Value |
| --------------------------------------------------------- | ----- |
| Official AFF object types (pin `5ed949a`)                 | 87    |
| Registered in `adt-plugin-gcts`                           | 87    |
| …dedicated handlers                                       | 12    |
| …generic round-trip handlers                              | 73    |
| …generic handlers without upstream examples (`http/smtg`) | 2     |
| abapGit emitting AFF JSON today                           | ~13   |
| abapGit legacy-XML only                                   | ~48   |

`wave2-generic.ts` is no longer a minimal-envelope stub: it is a
schema-aware generic emitter. The coverage oracle is stronger than direct
emitter validation: every upstream example must survive the production
file-tree → ADK → serialize round-trip. Therefore a dedicated
`objects/{type}.ts` file is an implementation kind, not the coverage
metric; the coverage gate distinguishes production round-trip support from
ADT reachability.

AFF-JSON-capable today: `bdef`, `desd`, `srvd`, and the
`createCdsAffSourceHandler` family (`ddls`, `dcls`, `ddlx`, `dteb`,
`dtix`, `dtdc`, `dsfd`, `drty`, `dtsc`, `dras`).

Format plumbing already exists end-to-end:
`FormatSerializeOptions.format: 'aff' | 'legacy'`
(`packages/adt-plugin/src/lib/format/format-plugin.ts`) and
`serializeDualFormat`/`serializeAffSource`/`affFromAffJson`/
`affGetSource`/`affSetSources` in
`packages/adt-plugin-abapgit/src/lib/handlers/source-resolver.ts`.

## Key architectural decisions

### 1. AFF JSON schema is the contract — not XSD

The XSD-first rule governs the **legacy `asx` XML** path only. For the AFF
path the official `{type}-v{n}.json` JSON Schema _is_ the formal contract —
stronger than XSD for this format because it is generated upstream from
the same `zif_aff_*` interfaces SAP serializes against. Per-type AFF work
therefore does **not** require the XSD/codegen pipeline; it requires:

1. a typed model generated from the JSON Schema,
2. a `toAffJson` mapper (ADK object data → AFF JSON),
3. companion-file wiring per the spec file-name grammar,
4. an ajv schema-validation + golden-fixture test.

### 2. Submodule is the vendor — never fetch at runtime

`git_modules/abap-file-formats` is already a git submodule pinned at
`5ed949a` — schemas (`{type}-v{n}.json`) and `examples/` come straight
from it; the pin lives in `.gitmodules`. Re-sync = `git submodule update
--remote git_modules/abap-file-formats` + a commit. AFF schemas are
marked unstable upstream ("might still change incompatibly") — the
submodule pin + `formatVersion` consts isolate us.

### 3. Typed models via codegen, not hand-written types

`packages/adt-plugin-gcts/scripts/generate-aff-schemas.ts` already exists
(`json-schema-to-typescript`, reading `git_modules` schemas) — wire its
`codegen` target output into `src/schemas/generated/{type}.ts` exporting
versioned type-only models (`Aff{Type}V{n}` namespaces). Validation does
not come from codegen — `affValidate` compiles the ajv validator at
runtime against the same vendored schema. Generated files are build
artifacts — never hand-edit.

### 4. `toAffJson` derivation from `toAbapGit`

SAP's ID-transformation convention maps the same underlying DDIC
structure to both envelopes: AFF `camelCase` property ↔ XML `UPPERCASE`
element (e.g. `header.originalLanguage` ↔ `HEADER/ORIGINALLANGUAGE`). For
the ~48 legacy-only types, the existing `toAbapGit` mapping is the primary
derivation source; the schema tells us exactly which fields to keep, drop
(AFF removes system/redundant fields), and rename. This is **mechanical
but verified per type** — schema validation plus upstream example
fixtures are the oracle.

### 5. Generic production round-trip coverage is real coverage — gaps stay explicit

All 87 types are already registered; the work is **not** to graduate every
wave2 type into near-identical dedicated boilerplate. The schema-aware
generic emitter is valid AFF coverage only when the pinned upstream
examples prove the full production file-tree → ADK → serialize round-trip.
A type graduates to a dedicated `objects/{type}.ts` file only when it
needs semantic mapping, source or companion behavior beyond generic
preservation, fail-closed projection of a typed ADK model, or
version-specific handling. `wave2-generic` remains the intentional
implementation for schema-conformant metadata-only types. The coverage
matrix tracks dedicated vs generic round-trip vs partial, failing,
unverified, and unsupported rows instead of equating support with file
count.

### 6. Support means production round-trip evidence

Every row uses a stronger oracle than handler registration. For each
upstream root metadata example, the coverage runner builds an in-memory AFF
file tree from the pinned example corpus, runs the production
`deserialize()` generator to construct the ADK object, serializes that
object through the registered AFF handler, validates the emitted root
metadata against the pinned schema, recursively compares upstream metadata,
and checks companion-file preservation. Arrays must round-trip with the same
length and order; object comparison requires every upstream field. One
schema-default exception is intentional: because every AFF schema declares
`header.abapLanguageVersion: "standard"` as the default and the serializers
omit defaults, omission of that exact header field is schema-equivalent
rather than data loss. Only an all-passing type is counted as `dedicated` or
`generic-roundtrip`; lossy or invalid rows become `partial` or `failing` with
example-level findings, and rows without examples remain `unverified`.

Fields that do not yet have a typed ADT semantic model may be preserved as
explicit format-level projections during this round-trip (for example AFF
fixed values or object-description catalogs). That preservation prevents
data loss, but the matrix still claims only file-format round-trip fidelity — not ADT
fetch/CRUD reachability or complete semantic coverage.

## Per-type effort model

Every type follows the same checklist (automatable for ~80% of types):

1. `aff-sync` vendor schema + examples (automatic).
2. `aff-codegen` emit typed model + validator (automatic).
3. `toAffJson`/`fromAffJson` mapper — from `toAbapGit` where present,
   else from schema `header`+body shape (semi-automatic, human-reviewed).
4. Companion files: derive file shape from the type's `examples/` dir —
   plain metadata, source-bearing (`.abap`/`.acds`/`.csn`/…), or
   texts-bearing (`.properties`).
5. Golden test: vendored upstream example parses→emits→validates.
6. Index + coverage matrix row records the evidence-backed support kind
   (`dedicated`, `generic-roundtrip`, `partial`, `failing`, `unverified`, or
   `unsupported`) rather than treating implementation file count as support.

## Wave plan

| Wave | Scope                                                                                                                                      | Size          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| W0   | Machinery: wire `generate-aff-schemas` codegen, `affValidate` ajv harness over `git_modules` examples, `aff-coverage` nx target + matrix   | infra         |
| W1   | Validate family semantics — AIF ×7, eDoc ×4, FLP/IAM/auth ×5, Notes ×2; implement only missing mapping/companion behavior, not boilerplate | 18            |
| W2   | Validate metadata singletons: `advc aobj apic aplo apob dcat dmon dobj ilmb intm rvbc saia sco2 sprv srvc sxtg` + `cfdf` (v2)              | 17            |
| W3   | Close source-bearing/special companion gaps: `ddla` (`.acds`), `csnm` (`.csn`), `evto`, `ints`, `iwng`, `docu`                             | 6             |
| W4   | abapGit AFF-JSON parity for its ~48 legacy-only types (in `adt-plugin-abapgit`, via `toAffJson` derived from `toAbapGit`)                  | ~48           |
| W5   | Conformance hardening: LIMU naming, `.properties` texts, namespace brackets, multi-`formatVersion`, deserialize parity, docs + CI gate     | cross-cutting |

_Generic round-trip rows are already AFF serialization-supported.
W1–W3 therefore close only evidence-backed semantic, validation, or
companion gaps; they no longer require every generic type to graduate to a
dedicated file. Per-type file shapes are derived from each type's
`examples/` dir during its wave, not pre-guessed here._

## Spec details the conformance layer must implement

From `docs/specification.md`:

- File name grammar:
  `<object_name>.<object_type>.[<sub_object_name>.<sub_object_type>.][<content_type>.][<language>.]<file_extension>`
- Namespace `(nmspc)` bracket conversion in file names.
- Mandatory metadata file `<name>.<type>.json` per object.
- `.properties` files carry per-language texts; language tag is BCP47.
- Formatting: UTF-8, no BOM, `\n` EOL, empty line at EOF, 2-space JSON
  indentation (`.editorconfig`-equivalent rules, emit-side enforced).

## Risks

- **Upstream instability** — AFF explicitly disclaims stability;
  `formatVersion` const in each schema + vendored snapshots + per-type
  version pin absorb this. A v2 bump becomes a schema re-sync + added
  variant, never a silent break.
- **JSON↔XML name drift** — the camelCase/UPPERCASE correspondence is a
  convention, not a guarantee (AFF drops redundant/system fields, renames
  some). Mitigated by schema-as-oracle: anything emitted is validated
  against the official schema, so drift surfaces as a test failure, not
  wrong output.
- **`docu` edge** — its schema lives as a root-level
  `file-formats/docu-v1.json` with no type dir; handle as a special case.
- **ADT reachability** — many of the 41 (IWNG, EDOC, SIA5…) have no ADT
  endpoint; they are serialize-only targets (import/fixture-driven),
  consistent with the plugin's separation of serialization from fetching.
- **Fixture quality** — upstream examples are minimal; augment with
  abapGit test repos / live exports where a type's semantics need more
  than the header-level example to pin down.
