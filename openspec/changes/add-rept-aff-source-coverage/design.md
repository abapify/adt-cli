## Context

The official SAP `textelements.xsd` defines `rept:textElement` as an
`adtcore:AdtMainObject` with zero or more `rept:subobject` children. Real
discovery evidence exposes `/sap/bc/adt/textelements/programs`; faithful public
sapcli program evidence shows metadata whose subobjects are `symbols`,
`selections`, and `headings`, with relative `source/<part>` links using
`application/vnd.sap.adt.textelements.<part>.v1` but no versions links. Public
sapcli class textelement evidence does show a versions link; that class evidence
is not evidence that program parts expose one. Public read-only probes provide
faithful program part payload bytes for all three media types.

Accordingly, this design implements versions consumption as a conditional,
fail-closed runtime capability: if a program part exposes a versions relation,
only exact per-feed immutable boundaries may materialize; if it does not, the
part remains a typed unsupported gap. No live SAP validation exists in this
change, and exact program text-pool materialization is not claimed to be
externally proven by the public program fixture.

This slice does not need to interpret properties syntax. AFF uses the same
payload shape in `.properties` files, so the correct serialization is a
byte-faithful copy of the selected immutable body into the standard filename.

## Goals / Non-Goals

**Goals:**

- Typed read-only schema/contract/model chain for `PROG/PX` text pools.
- Explicit-evidence-only `LIMU/REPT` ownership resolution.
- Conditional exact immutable selection per text-pool part when that part exposes a versions relation; unsupported typed gaps otherwise.
- AFF-only output filenames for the language exposed by the loaded metadata.

**Non-goals:**

- Writes, locks, activation, deletion, translation fanout, active-head fallback,
  legacy TPOOL serialization, CLAS/FUGR pools, or heuristic ownership.
- Copying payload into `.adt` descriptors, or claiming unevidenced live program versions behavior.

## Decisions

### 1. PROG/PX is a precise read-only ADK type

`PROG/PX` is registered to a loadable text-pool model whose object URI is
`/sap/bc/adt/textelements/programs/<percent-encoded lowercase name>` (for
example `%2Ffix%2Fztextpool_model` for `/FIX/ZTEXTPOOL_MODEL`). The model implements the
loaded-metadata contract by storing the parsed inner `rept:textElement` object.
No main `PROG` registration is widened and no write-capable contract helper is
used.

### 2. LIMU/REPT ownership evidence must be same-name and non-deleted

A row resolves only when it is not a deletion row and either its wbtype is
`PROG/PX` or its URI is exactly the program textelements resource for the same
decoded object name. If both are present they must not contradict one another.
`CLAS/OCX`, FUGR forms, missing evidence, mismatched names, composite names,
and deletion rows produce typed unsupported ownership diagnostics. The leaf
name is never suffix-stripped or parsed as a composite.

### 3. rept:subobject discovery is narrow

Manifest discovery reads only `rept:subobject` entries named `symbols`,
`selections`, or `headings`. For each subobject, source links are selected by
the ADT source relation; duplicate links for the same href (including vendor
media plus `text/html` duplicates) collapse to one component. Relative URIs use
the existing safe ADT-relative resolver. A missing versions relation is a typed
unsupported component. Other subobjects are ignored rather than guessed.

### 4. Exactness is never derived for text pools

There is no evidence that version ids are comparable across text-pool part
feeds. Therefore the sibling-derived boundary mechanism is not applied to
`PROG/PX`. A part materializes only when its own feed has contiguous in-scope
provenance and the ordinary selection returns `exact: true`. Otherwise the row
stays ambiguous/unsupported and becomes a typed gap. Active head content is
never a substitute.

### 5. AFF serialization copies payload bytes, not semantics

In AFF mode, `symbols` maps to `texts`, while `selections` and `headings` map
to their same-named AFF segments. Namespaced object names use AFF filename
encoding (`/NMSPC/NAME` → `(nmspc)name`). The language is the lowercase single
language exposed by loaded metadata (`language` when present, otherwise
`masterLanguage`); absent language evidence or a value outside the validated
two-letter AFF filename shape is a typed format failure. The raw selected
string is not newline-normalized, parsed, escaped, or copied into any metadata
descriptor. Legacy output has no validated TPOOL mapping and raises
`FORMAT_SOURCE_COMPONENT_UNSUPPORTED`.

### 6. Runtime link types are generated soundly

The flattened `textelements` type must expose the same `atom:link` arrays that
runtime parsing preserves. The generator therefore resolves referenced element
declarations through transitive XSD imports instead of only direct imports.
Generated output is produced through the normal generation path; generated
files are never hand-edited.

## Risks / Trade-offs

- Public program evidence is faithful but sanitized and contains no versions links; live SAP validation and externally evidenced exact program materialization are not claimed.
- AFF output for this slice emits the text-pool payload files for explicitly
  selected components. It does not implement full PROG AFF metadata.
- Separate PROG/PX identity is needed so text-pool exactness is not mixed with
  program main-source history or unjustified sibling derivation.
