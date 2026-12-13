# Proposal — Honor `use="required"` on Attribute References in Generated TypeScript

## Why

Per W3C XML Schema, a local attribute reference (`<xsd:attribute ref="..." use="required"/>`) may carry ref-local `use` that overrides the referenced declaration's default. The ts-xsd interface generator currently hard-codes every attribute reference as optional (`hasQuestionToken: attr.ref ? true : ...`), which loses mandatory cardinality. Real SAP ADT schemas (`chkc.xsd`, `chko.xsd`) declare `<xsd:attribute ref="adtcore:name" use="required"/>`, so the generated `chkc.types.ts` / `chko.types.ts` incorrectly type `name` as optional even though the walker already surfaces the required semantics correctly.

## What changes

- The ts-morph interface generator SHALL derive attribute optionality from the effective `use` attribute for both direct attributes and attribute references: `use="required"` yields a non-optional property, absent or `use="optional"` yields an optional property, and `use="prohibited"` removes the property.
- Property naming (namespace-prefix stripping) and attribute type resolution remain unchanged.
- Generated `adt-schemas` types are regenerated through the normal Nx codegen path; the only expected drift is required `name` cardinality in schemas that genuinely use required attribute refs (custom CHKC/CHKO) and in flattened aggregate types that inline those schemas.

## Scope boundaries

This change covers required/optional/prohibited cardinality for attribute references only. It does not resolve the referenced attribute declaration's own `use` default when the ref carries no `use` (refs without `use` remain optional, matching prior behavior), does not infer attribute types from the referenced declaration, and does not redesign QName/namespace type resolution (tracked separately).
