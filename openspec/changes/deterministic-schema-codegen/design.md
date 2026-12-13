## Context

The generated schema tree is produced by `ts-xsd` from two input families:
hand-maintained `.xsd/custom` files and extracted `.xsd/sap` files. The
checked-in output no longer matches the current generator and input state. The
dominant drift is not random byte noise: it is stale output plus pipeline
semantics that let formatting, malformed input, and incomplete dependency
closure diverge from what the canonical command claims to enforce.

Three independent correctness hazards exist:

1. `@xmldom/xmldom`'s default parser can return a document after reporting XML
   syntax errors. XSD parsing used that lenient default, so malformed custom
   XSD could silently lose sequence content.
2. Codegen dependency discovery catches parse failures and continues, and
   schema linking was configured with `throwOnMissing: false`. Missing or
   malformed referenced schemas could therefore produce incomplete output.
3. Flattened interface generation did not retain the complete transitive
   import closure when content was merged through `xs:include`. References
   such as `atom:link`, `adtcore:objectReferences`, and
   `adtcomp:templateLink` could be dropped or degraded to `unknown` even
   though the input closure declared them.

Formatter ownership was also contradictory: the canonical command ran Prettier
on generated files, but the root `.prettierignore` matched all
`**/schemas/generated` trees, so that command did not format them. The broad
ignore also covers unrelated plugin generated trees that currently have large
pre-existing unformatted output.

## Decisions

### Fail closed for malformed XSD input

`parseXsd` uses the same fail-stop XML parser configuration as runtime XML
parsing. Both parsers stop on warning-level repairable malformed XML as well
as error-level syntax failures. An XSD or runtime XML payload that is not
well-formed XML is invalid input and rejects the operation. This is source
correctness, not generator leniency.

Dependency discovery propagates parse failures instead of converting them to
warnings. Target-schema parse/link failures are accumulated in the runner
result, which the CLI already treats as a failing command; recursive dependency
discovery throws with the referenced schema name rather than silently omitting
that dependency.

### Missing schemaLocation references fail closed for codegen

`linkSchema` is invoked with `throwOnMissing: true` in the codegen runner. A
`schemaLocation` may be a hint in the XSD specification, but this generator
cannot truthfully generate a target closure it cannot load. Missing files are
therefore codegen input errors. Imports without `schemaLocation` remain
non-fatal because there is no location to load; they simply do not contribute
linked content.

Element and named type references are fail-closed too. An unbound element
prefix already threw; a bound element reference with no declaration in the
transitive import/include closure now throws as well instead of silently
dropping the property. A named type reference that is neither a built-in XSD
type nor a declared simple/complex type in the generation closure likewise
throws instead of degrading to accidental `unknown` output.

The investigation exposed a second pre-existing type correctness bug: generated
TypeScript names could collide even when the XSD names were distinct. For
example complexType `Package` normalized to `PackageType`, colliding with the
real simpleType `PackageType`; the simple type alias was then skipped and the
attribute flattened to `unknown`. Type generation now uses a deterministic
collision-free registry. Schemas without collisions keep historical names;
colliding complex types receive a deterministic `ComplexType` disambiguator.
This is why regeneration legitimately corrects several pre-existing `unknown`
attributes to their input-declared string or enumeration types.

Recursive object graphs remain an explicit flattening boundary: where a complex
type recursively contains itself (`CoverageNodes`, `SapnewRel`, and log
component values), fully inlining the type forever is impossible, so the
existing cycle cutoff still emits `unknown` at the recursive edge. Those are
not unresolved references; all non-recursive missing named type references now
fail closed. A general recursive-type representation redesign is outside this
slice.

### Preserve the transitive import closure through includes

`resolveSchema(..., { keepImportsRef: true })` now retains a deterministic
transitive `xs:import` closure, including imports reached through `xs:include`.
Element lookup searches both `$imports` and `$includes`, because included
schemas are in scope by XSD semantics. Direct interface-generation calls use
the same semantic boundary by merging linked include declarations into the
effective generation schema with deterministic first-declaration precedence.
Included type declarations are therefore generated with the including schema
rather than being treated as foreign imports. This is the root generator fix
that makes the existing correct reference resolution visible in flattened
output; regeneration alone was not sufficient for every affected schema. The
obsolete manual `chkoParameter` workaround imports are removed from the
check-variant input chain; the production form-template fixture must still
parse with the same generated type shape.

Simple-content inheritance is flattened semantically rather than naming the
containing base interface as the scalar value: extension- and
restriction-derived complex simple-content bases are followed to their scalar
simple or built-in XSD base, and inherited simple-content attributes are
collected before derived attributes. The chain resolution carries the schema
that declared each base, so imported schemas with colliding local names do not
restart lookup at the document root. Invalid or circular simple-content bases
fail loudly, while schema-graph walking itself is cycle-safe so loose cyclic
import fixtures cannot turn a missing complex-type lookup into unbounded
recursion.

Direct include merging is intentionally a generation view, not a schema
rewrite. It preserves deterministic first-declaration precedence while also
carrying the include closure's namespace bindings and transitive imports into
that view. This covers included declarations whose references depend on their
originating include dependency closure without claiming a full namespace-aware
type-system redesign.

XML well-formedness includes character legality. In addition to parser
diagnostics, XSD/runtime input is rejected when it contains code points outside
the XML 1.0 character range because the DOM implementation can otherwise skip
illegal text without reporting a diagnostic.

### Narrow formatter ownership

The broad `**/schemas/generated` ignore is replaced by explicit ignores for
the unrelated `adt-plugin-gcts` and `adt-plugin-abapgit` generated trees.
`adt-schemas/src/schemas/generated` is therefore part of normal Prettier
formatting, and the canonical codegen formatting step is real rather than a
no-op. Plugin formatting debt is not swept into this slice.

### Correct malformed custom XSD at source

The doubled quote characters in hand-maintained custom XSD `maxOccurs`
attributes are input corruption. They are corrected in `.xsd/custom`; generated
output is then regenerated. Generated files are never manually patched as the
fix.

### Clean the complete generated tree

The generated tree is more than the raw-schema `outputDir`: flattened types,
typed exports, and indexes live in sibling or aggregate files. `clean: true`
only removed the schema-literal output directory, allowing stale files such as
`abapProgram.types.ts` and `abapFunctionGroup.types.ts` to survive forever.
The `adt-schemas` config removes `src/schemas/generated` in `beforeAll` before
canonical generation. The hook receives the runner dry-run state and skips the
delete when mutation is disabled. Deleting those two stale files is legitimate
because the canonical target closure no longer generates them and nothing
references them.

### Pin and cache the SAP input without vendoring it

The download target uses the versioned repository
`https://tools.hana.ondemand.com/2026-12`, independently verified as currently
byte-identical to `latest` for both metadata jars and containing ADT core
`3.62.1`. The cache is version-scoped at `.cache/2026-12`, preventing old and
new pin generations from sharing one plugin directory when the pin changes.

The extracted `.xsd/sap` tree remains external and non-committed. CI caches
only that pinned cache directory, refreshes small metadata on each run, runs
the download target, and then runs the freshness gate. Extraction receives the
exact artifact list selected from that current metadata rather than scanning
every stale sibling jar in the additive cache, and incomplete downloads fail
before extraction. The target invokes the built `p2-cli` entrypoint directly
after its explicit Nx build dependency rather than resolving a workspace bin:
fresh bun installs cannot link a bin whose target does not exist until the
post-install build. This does not claim reproducibility if SAP mutates the
versioned repository or serves different bytes; it makes the boundary explicit
instead of hiding it behind moving `latest` input.

### Deterministic filesystem ordering and collision boundary

P2 JAR discovery sorts paths before extraction, making overwrite order for
same-basename `model/*.xsd` entries explicit rather than dependent on raw
filesystem enumeration. The normalization walk is sorted as cheap defense in
depth.

Independent inventory confirms collision-prone generic `contentData.xsd` and
`facets.xsd` inputs are outside the current target closure; only `schema.xsd`
references generic `contentData.xsd`, and `schema.xsd` is not in the closure.
`httpServiceContentData.xsd` is extracted directly from the intended UCON jar.
Therefore this slice documents the boundary and does not invent a broad
contentData ownership redesign.

### Exact freshness and idempotency gate

`adt-schemas:codegen:check` stages `.xsd` and `ts-xsd.config.ts` in the
repository-local ignored `tmp/` directory, runs the canonical `ts-xsd` plus
Prettier pipeline twice, compares complete generated trees byte-for-byte, and
then compares canonical output with the checked-in tree. The stage explicitly
links the workspace `ts-xsd` package and invokes the already built CLI
entrypoint because fresh isolated installs do not expose that generated bin
through `npx`. It fails if `.xsd/sap` is absent rather than silently skipping
or downloading implicitly. The `adt-schemas:codegen` target is not Nx-cached
because generator-source changes are outside its declared XSD/config inputs
and a cache hit could restore stale generated output. This is an exact output
comparison, not a grep-based proxy.

## Non-goals

- No schema-feature expansion beyond regeneration of what current schemas and
  corrected generator semantics already describe.
- No transaction-consistency or TUI behavior.
- No live SAP validation or live-system claims.
- No broad type-resolution redesign, unrelated formatting sweep, dependency
  upgrade, or scanner suppression.
- No committed partial workaround if whole-tree byte idempotency cannot be
  demonstrated; the exact blocker must be reported instead.
