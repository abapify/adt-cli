# Design: declaration-scoped QName resolution

## XML Schema semantics applied

XSD type references are QName-valued references to schema components. The
local name is matched together with the namespace name. A prefixed QName uses
the namespace URI bound to that prefix in the XML namespace scope where the
QName appears; an unbound prefix is invalid. Namespace prefixes are aliases:
two prefixes bound to the same URI identify the same namespace. Included schema
components join the including namespace symbol space, but their QName lexical
meaning remains tied to the schema document in which the reference appeared.

This slice does not claim full element-level XML namespace scoping. `parseXsd`
currently captures namespace bindings only on the schema root in `$xmlns`;
nested redeclarations are outside the codegen inputs available here. The
implemented scope is therefore schema-document bindings plus preservation of
which schema document a merged include declaration came from. Changing parsing
or adding nested namespace-scope capture is explicitly out of scope.

Unprefixed QName compatibility is deliberately conservative in this slice.
Strict XSD interpretation depends on in-scope default namespace declarations:
an unprefixed QName uses the default namespace when one is bound and is a
no-namespace QName otherwise. A present `$xmlns` map is therefore decisive
even when it contains no default binding: the reference is a no-namespace
reference, not a target-namespace or same-local foreign reference. A non-XSD
default namespace never selects an XML Schema built-in merely because the
local name is `string` or another built-in local name, and a documented
no-namespace QName does not select an unprefixed built-in shorthand either.

For other unqualified references, many existing in-memory fixtures omit
`$xmlns` and use unprefixed local or no-namespace references. The resolver
uses exact namespace lookup when a namespace is known (including the known
no-namespace case above) and retains the prior local/import compatibility
path only when the namespace cannot be inferred because the schema object has
no `$xmlns` map at all.

## Resolution seam and identity

A central codegen QName resolver parses a QName into prefix, local name, and
namespace URI using a declaration-specific lexical schema context. Imported
type metadata is indexed by a canonical key of `(namespace URI or the XSD
no-namespace marker, local name)`. Simple and complex type definitions share
the XSD type-definition symbol space for this lookup. The key deliberately is
not a raw concatenation and cannot collide across namespace/local-name
boundaries.

Generated TypeScript imports are keyed by the resolved imported declaration,
not by the reference spelling. This makes namespace aliases converge on one
binding while preserving deterministic collision aliases when two foreign
declarations generate the same TypeScript name.

`resolveSchema` performs one irreversible transformation before codegen:
complexContent inheritance expansion. Its collector therefore also records the
lexical schema document and effective namespace of each complex type and
resolves extension bases by expanded QName before merging inherited content.
This prevents import order or same-named foreign types from deciding which
base is flattened into a derived type. The legacy local-name fallback remains
only for incomplete unqualified inputs; a bound foreign namespace with no
matching declaration is left unexpanded for the strict codegen boundary rather
than being replaced by a same-named type from another namespace. Substitution
group matching and runtime `parseXml` resolution still have legacy local-name
erasure; this slice only preserves lexical provenance when those expansions
feed interface generation.

## Include provenance

`mergeIncludedDeclarations` reuses declaration objects. Codegen records schema
provenance for object graphs before merging in a `WeakMap` from declaration
object to resolution context and uses that provenance as the lexical context
for QName-bearing references. No declaration objects are cloned and no W3C
schema shape is extended. Import provenance is registered before the root
composite so object-shared foreign declarations in a pre-resolved schema keep
their original lexical bindings. If an object has no recorded provenance, the
current effective schema remains the fallback context for compatibility with
manually constructed inputs.

The provenance map records both the originating schema document and the
effective namespace assigned through inclusion. Lexical meaning and namespace
membership remain separate resolution concerns: no-namespace declarations
included into a target namespace are looked up through the effective schema
view, while their internal QName prefixes continue to mean the bindings of the
included document.

XSD chameleon inclusion also transforms QName references in no-namespace
schema documents. The resolver models that transformation for QName-valued
attributes such as `type`, `base`, `ref`, and `itemType` by assigning an
otherwise namespace-less unprefixed QName in included content to the including
schema's target namespace. Once that transformation assigns a namespace, the
lookup is fail-closed: a missing component in the including namespace is an
error and never falls back to a foreign or no-namespace declaration with the
same local name.

Element references use the same provenance split: the originating schema
supplies lexical prefix bindings, while the effective merged schema supplies
the declaration lookup scope. This is necessary because xs:include merging
moves declarations out of the original schema object without cloning them.

## Failure behavior

When a schema document has a present `$xmlns` binding map, a prefixed reference
whose prefix is absent from that map fails closed, including `xs:` and `xsd:`
references. Completely absent `$xmlns` metadata remains a legacy incomplete
input case: schema objects constructed directly in TypeScript historically used
unbound `xs`/`xsd` shorthand and sometimes relied on local-name fallback. That
compatibility does not apply once binding metadata is present but incomplete.

A prefixed reference whose namespace is bound but whose `(namespace, local)`
type declaration is absent fails closed rather than falling through to a
foreign same-named type. Legacy unqualified references retain the existing
local/import fallback only when no exact namespace can be established, avoiding
a breaking change for incomplete schema objects already accepted by the package.

`resolveSchema` can produce a pre-merged composite schema whose root arrays
contain foreign or include-copied declarations. When `keepImportsRef` retains
linked schema metadata, it also retains direct `$includes` as provenance links
and keeps the root document's lexical `$xmlns` bindings rather than leaking
foreign or include bindings into root scope. Exact imported or copied
declarations can then be matched by object identity; codegen uses the composite
local representation without emitting a spurious duplicate import.
`resolveSchema` also keeps a process-local WeakMap from clones created by
inheritance/substitution expansion back to their source declarations, so that
identity survives the clones the resolver itself must create. Re-resolving an
already resolved schema accumulates into that existing provenance map rather
than replacing it with only the newest wrapper links. When provenance
is dropped, a foreign QName cannot be proven to identify root-array
declarations; it therefore fails closed rather than treating a distinct
root-local declaration as namespace-equivalent. Composite-array copying does
not change namespace membership: when provenance identifies a copied
declaration as foreign, an exact reference to the root namespace must not use
that declaration as a root component. Before selecting a local simple or
complex candidate, codegen filters composite-array candidates by that expanded
namespace so first-copy order cannot hide a root declaration behind a foreign
same-local declaration of the other kind. Consumers that intentionally use the
legacy pre-merged pipeline need to retain linked schema metadata for foreign
QName references. Internal generator shallow copies of a resolved schema carry
the same process-local clone provenance; this is not part of the W3C schema
shape or serialized schema literals.

Import tracking uses the same effective include-merged view that declaration
generation uses. Include-only transitive imports are therefore part of the
tracked closure. Merged views are cached per original schema object for one
generation pass, preventing two shallow wrappers around the same original
schema from becoming false ambiguity while preserving ambiguity for distinct
declaration objects. Loader filenames are lexical to their importing document
rather than canonical module identities, so flattening copies only the
linked-schema shell graph and assigns collision-free root-level module names
inside the in-memory type-checking project. Declaration objects remain shared
for provenance identity, and this internal module layout does not change the
emitted non-flattened file contract.

Imported pre-resolved composites are indexed by each declaration's provenance
namespace rather than unconditionally by the containing composite namespace.
Resolver clone origins canonicalize candidate identity, so one declaration
reached through multiple include or composite views is deduplicated while
genuinely distinct declaration objects remain ambiguous. Dependency lexical
provenance is registered before the imported composite object graph because
provenance is first-write. Flattened array rendering parenthesizes union
element types before applying the TypeScript array suffix, preserving type
operator precedence.
