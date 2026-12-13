import type { Import as XsdImport, Schema } from '../xsd/types';
import { copyResolvedDeclarationOrigins } from '../xsd/resolve';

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
  const merged = [...(local ?? [])].filter((declaration) => declaration.name);
  const names = new Set(merged.map((declaration) => declaration.name));

  for (const includedSchema of includedSchemas) {
    for (const declaration of select(includedSchema) ?? []) {
      if (!declaration.name || names.has(declaration.name)) continue;
      names.add(declaration.name);
      merged.push(declaration);
    }
  }

  return merged.length > 0 || local ? merged : undefined;
}

function mergeNamespaceBindings(
  schema: Schema,
  includedSchemas: readonly Schema[],
): Schema['$xmlns'] {
  const merged: Record<string, string> = {};
  Object.assign(merged, schema.$xmlns);
  for (const includedSchema of includedSchemas) {
    for (const [prefix, namespace] of Object.entries(
      includedSchema.$xmlns ?? {},
    )) {
      if (!(prefix in merged)) merged[prefix] = namespace;
    }
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeLinkedImports(schemas: readonly Schema[]): Schema[] | undefined {
  const imports: Schema[] = [];
  const seen = new Set<Schema>();
  for (const schema of schemas) {
    for (const imported of schema.$imports ?? []) {
      if (seen.has(imported)) continue;
      seen.add(imported);
      imports.push(imported);
    }
  }
  return imports.length > 0 ? imports : undefined;
}

function mergeImportDeclarations(
  schemas: readonly Schema[],
): XsdImport[] | undefined {
  const imports: XsdImport[] = [];
  const seen = new Set<string>();
  for (const schema of schemas) {
    for (const imported of schema.import ?? []) {
      const key = `${imported.namespace ?? ''}\0${imported.schemaLocation ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      imports.push(imported);
    }
  }
  return imports.length > 0 ? imports : undefined;
}

/** Return the include-merged view for a schema, memoized for one generation pass. */
export function mergedSchemaView(
  schema: Schema,
  cache: WeakMap<Schema, Schema>,
): Schema {
  const cached = cache.get(schema);
  if (cached) return cached;
  const merged = mergeIncludedDeclarations(schema);
  cache.set(schema, merged);
  return merged;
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

  const schemas = [schema, ...includedSchemas];
  const xmlns = mergeNamespaceBindings(schema, includedSchemas);
  const linkedImports = mergeLinkedImports(schemas);
  const importDeclarations = mergeImportDeclarations(schemas);

  const merged: Schema = {
    ...schema,
    ...(xmlns ? { $xmlns: xmlns } : {}),
    ...(linkedImports ? { $imports: linkedImports } : {}),
    ...(importDeclarations ? { import: importDeclarations } : {}),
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
  copyResolvedDeclarationOrigins(schema, merged);
  return merged;
}
