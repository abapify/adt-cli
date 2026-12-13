# Preserve declaration-scoped QName bindings in ts-xsd codegen

## Why

`schemaToSourceFile` currently keys imported type declarations only by local
name and strips QName prefixes before lookup. When two imported schemas declare
the same local type name, the later registration overwrites the earlier one and
an explicit reference such as `a:Value` can bind to schema B's `Value`.
Include merging additionally copies declarations into the including schema's
effective view without retaining which schema document supplied the lexical
namespace bindings for references inside those declarations.

This violates XML Schema QName semantics: a QName prefix is meaningful only
through the namespace binding in scope in the schema document where the QName
appears, and type references resolve to a component by the pair
`(namespace name, local name)`, not by local name alone.

## What Changes

- Introduce one namespace-aware type-reference resolution seam for ts-xsd
  TypeScript interface generation.
- Track imported simple and complex type declarations by namespace identity
  plus local name rather than by local name alone.
- Preserve declaration provenance through include merging using object identity
  so references inside included declarations are interpreted with the included
  schema document's bindings.
- Fail closed for unbound prefixed type references and for exact namespace
  matches that have no declaration. In a schema document with `$xmlns` but no
  default namespace, unprefixed type references are strict no-namespace
  references. Preserve the existing permissive fallback only for legacy
  unqualified references whose namespace cannot be inferred from incomplete
  in-memory schema fixtures with no `$xmlns` map. Exact foreign QNames do not
  fall back to distinct root-local declarations; pre-merged schemas need
  retained import provenance to establish that a copied declaration is the
  referenced foreign declaration.
- Keep generated import aliases deterministic and collision-free.
- Add focused regression coverage for colliding imported type names across
  restriction bases, element/attribute references, simpleContent,
  complexContent, include provenance, namespace aliases, and existing strict
  element-reference behavior.

## Non-goals

- No redesign of runtime XML parsing, schema resolution/building, AFF
  validation, or generated SAP schema content.
- No hand-editing of generated schema output.
- No attempt to recover provenance for schema objects serialized and re-created
  across process boundaries; object-identity provenance is necessarily an
  in-memory codegen contract.

## Capabilities

### New Capabilities

- `ts-xsd-codegen-qname` — namespace-aware QName type-reference resolution and
  deterministic TypeScript import binding for generated interfaces.

## Impact

The implementation is primarily in `packages/ts-xsd` codegen and its tests.
Its stricter validation exposed missing namespace declarations in the
hand-maintained custom `chkvFormTemplate.xsd`; that XSD source is corrected and
generated schema artifacts are refreshed rather than hand-edited. Generated
TypeScript output also changes where the previous local-name lookup proved
wrong, including discovery template links whose attributes come from
`templatelink.xsd` rather than the colliding atom-like `linkType` shape.
Correct schemas without collisions retain their existing output shape.
