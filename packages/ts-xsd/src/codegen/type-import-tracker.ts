import { expandedQNameKey } from '../xsd/qname';
import { resolvedDeclarationOrigin } from '../xsd/resolve';
import type { Schema } from '../xsd/types';
import { mergedSchemaView } from './include-merger';
import { createTypeNameRegistry, toInterfaceName } from './type-name-registry';
import {
  registerSchemaProvenance,
  type DeclarationProvenance,
  type ImportedTypeInfo,
} from './type-reference-resolver';

/**
 * Resolver function for loading schemas by schemaLocation.
 * @param schemaLocation - The schemaLocation path from the import element
 * @param basePath - Optional base path for resolving relative paths
 * @returns The resolved Schema, or undefined if not found
 */
export type SchemaLocationResolver = (
  schemaLocation: string,
  basePath?: string,
) => Schema | undefined;

export interface TypeImportTrackingOptions {
  schemaLocationResolver?: SchemaLocationResolver;
  basePath?: string;
}

export interface TypeImportTrackerContext {
  /** Expanded-QName key -> candidates; multiple distinct candidates are ambiguous. */
  importedTypes: Map<string, ImportedTypeInfo[]>;
  /** Legacy compatibility index for unqualified references in incomplete schema objects. */
  importedTypesByLocalName: Map<string, ImportedTypeInfo[]>;
  declarationProvenance: DeclarationProvenance;
  provenanceSchemas: Set<Schema>;
  mergedSchemas: WeakMap<Schema, Schema>;
}

interface TypeDeclarationTracking {
  declarations: readonly { name?: string }[];
  generatedNames: ReadonlyMap<string, string>;
  schemaName: string;
  schema: Schema;
  kind: 'complex' | 'simple';
  ctx: TypeImportTrackerContext;
}

function canonicalDeclaration(
  schema: Schema,
  declaration: { readonly name?: string },
): object {
  return resolvedDeclarationOrigin(schema, declaration) ?? declaration;
}

function addImportedTypeCandidate(
  map: Map<string, ImportedTypeInfo[]>,
  key: string,
  candidate: ImportedTypeInfo,
): void {
  const candidates = map.get(key) ?? [];
  const candidateDeclaration = canonicalDeclaration(
    candidate.schema,
    candidate.declaration,
  );
  const alreadyTracked = candidates.some((existing) => {
    const existingDeclaration = canonicalDeclaration(
      existing.schema,
      existing.declaration,
    );
    return (
      existingDeclaration === candidateDeclaration &&
      existing.kind === candidate.kind &&
      existing.identityKey === candidate.identityKey
    );
  });
  if (!alreadyTracked) candidates.push(candidate);
  map.set(key, candidates);
}

function declarationNamespace(
  schema: Schema,
  declaration: { readonly name?: string },
  ctx: TypeImportTrackerContext,
): string | undefined {
  const origin = resolvedDeclarationOrigin(schema, declaration);
  if (origin) {
    const originContext = ctx.declarationProvenance.get(origin);
    if (originContext) return originContext.targetNamespace;
  }
  return (
    ctx.declarationProvenance.get(declaration)?.targetNamespace ??
    (schema.targetNamespace || undefined)
  );
}

function trackTypeDeclarations(input: TypeDeclarationTracking): void {
  for (const declaration of input.declarations) {
    if (!declaration.name) continue;
    const namespaceUri = declarationNamespace(
      input.schema,
      declaration,
      input.ctx,
    );
    const identityKey = expandedQNameKey(namespaceUri, declaration.name);
    const candidate: ImportedTypeInfo = {
      schemaName: input.schemaName,
      interfaceName:
        input.generatedNames.get(declaration.name) ??
        toInterfaceName(declaration.name),
      schema: input.schema,
      declaration,
      kind: input.kind,
      localName: declaration.name,
      namespaceUri,
      identityKey,
    };
    addImportedTypeCandidate(input.ctx.importedTypes, identityKey, candidate);
    addImportedTypeCandidate(
      input.ctx.importedTypesByLocalName,
      declaration.name,
      candidate,
    );
  }
}

function trackDeclaredTypeNames(
  importedSchema: Schema,
  schemaName: string,
  ctx: TypeImportTrackerContext,
): void {
  const registry = createTypeNameRegistry(importedSchema);
  trackTypeDeclarations({
    declarations: importedSchema.simpleType ?? [],
    generatedNames: registry.simpleTypes,
    schemaName,
    schema: importedSchema,
    kind: 'simple',
    ctx,
  });
  trackTypeDeclarations({
    declarations: importedSchema.complexType ?? [],
    generatedNames: registry.complexTypes,
    schemaName,
    schema: importedSchema,
    kind: 'complex',
    ctx,
  });
}

function trackImportedTypes(
  importedSchema: Schema,
  ctx: TypeImportTrackerContext,
  seen = new Set<Schema>(),
): void {
  if (seen.has(importedSchema)) return;
  seen.add(importedSchema);

  const schemaName = importedSchema.$filename?.replace('.xsd', '') ?? 'unknown';
  const effectiveImportedSchema = mergedSchemaView(
    importedSchema,
    ctx.mergedSchemas,
  );
  // Cyclic XSD imports are invalid for many validators but occur in loose
  // fixtures; type tracking must not recurse forever. Dependencies are
  // registered before a pre-resolved composite graph so first-write provenance
  // retains their declaring lexical context.
  for (const nested of effectiveImportedSchema.$imports ?? []) {
    trackImportedTypes(nested, ctx, seen);
  }

  registerSchemaProvenance({
    schema: importedSchema,
    lookupSchema: effectiveImportedSchema,
    targetNamespace: effectiveImportedSchema.targetNamespace,
    provenance: ctx.declarationProvenance,
    seenSchemas: ctx.provenanceSchemas,
  });
  trackDeclaredTypeNames(effectiveImportedSchema, schemaName, ctx);
}

function trackSchemaLocationImport(
  imp: { schemaLocation?: string },
  resolver: SchemaLocationResolver,
  basePath: string | undefined,
  ctx: TypeImportTrackerContext,
): void {
  if (!imp.schemaLocation) return;

  const resolvedSchema = resolver(imp.schemaLocation, basePath);
  if (resolvedSchema) {
    trackImportedTypes(resolvedSchema, ctx);
  }
}

/** Track types referenced from schemaLocation imports and linked $imports. */
export function trackSchemaImports(
  schema: Schema,
  options: TypeImportTrackingOptions,
  ctx: TypeImportTrackerContext,
): void {
  if (options.schemaLocationResolver && schema.import) {
    for (const imp of schema.import) {
      trackSchemaLocationImport(
        imp,
        options.schemaLocationResolver,
        options.basePath,
        ctx,
      );
    }
  }

  for (const importedSchema of schema.$imports ?? []) {
    trackImportedTypes(importedSchema, ctx);
  }
}
