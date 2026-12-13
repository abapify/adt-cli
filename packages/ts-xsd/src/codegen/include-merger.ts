import type { Schema } from '../xsd/types';

function collectIncludedSchemas(
  schema: Schema,
  seen = new Set<Schema>([schema]),
): Schema[] {
  const includedSchemas: Schema[] = [];
  for (const included of schema.$includes ?? []) {
    if (seen.has(included)) continue;
    seen.add(included);
    includedSchemas.push(included, ...collectIncludedSchemas(included, seen));
  }
  return includedSchemas;
}

function mergeDeclarationArrays<T extends { name?: string }>(
  local: readonly T[] | undefined,
  includedSchemas: readonly Schema[],
  select: (schema: Schema) => readonly T[] | undefined,
): T[] | undefined {
  const merged = [...(local ?? [])];
  const names = new Set(merged.map((declaration) => declaration.name));

  for (const includedSchema of includedSchemas) {
    for (const declaration of select(includedSchema) ?? []) {
      if (declaration.name && names.has(declaration.name)) continue;
      if (declaration.name) names.add(declaration.name);
      merged.push(declaration);
    }
  }

  return merged.length > 0 || local ? merged : undefined;
}

/**
 * xs:include declarations share the including schema's symbol space. Direct
 * generation APIs therefore need the same effective declaration view that the
 * schema resolver produces, while preserving `$includes` for namespace-aware
 * element lookup.
 */
export function mergeIncludedDeclarations(schema: Schema): Schema {
  const includedSchemas = collectIncludedSchemas(schema);
  if (includedSchemas.length === 0) return schema;

  return {
    ...schema,
    element: mergeDeclarationArrays(
      schema.element,
      includedSchemas,
      (included) => included.element,
    ),
    complexType: mergeDeclarationArrays(
      schema.complexType,
      includedSchemas,
      (included) => included.complexType,
    ),
    simpleType: mergeDeclarationArrays(
      schema.simpleType,
      includedSchemas,
      (included) => included.simpleType,
    ),
    group: mergeDeclarationArrays(
      schema.group,
      includedSchemas,
      (included) => included.group,
    ),
    attributeGroup: mergeDeclarationArrays(
      schema.attributeGroup,
      includedSchemas,
      (included) => included.attributeGroup,
    ),
  };
}
