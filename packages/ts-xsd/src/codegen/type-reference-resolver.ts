import type {
  Schema,
  TopLevelComplexType,
  TopLevelSimpleType,
} from '../xsd/types';
import {
  expandedQNameKey,
  isDocumentedNoNamespaceQName,
  parseSchemaQName,
  type ParsedSchemaQName,
} from '../xsd/qname';
import { resolvedDeclarationOrigin } from '../xsd/resolve';
import { XSD_BUILT_IN_TYPES } from './xsd-built-in-types';

const XSD_NAMESPACE = 'http://www.w3.org/2001/XMLSchema';

export interface ImportedTypeInfo {
  schemaName: string;
  interfaceName: string;
  schema: Schema;
  declaration: { readonly name?: string };
  kind: 'complex' | 'simple';
  localName: string;
  namespaceUri?: string;
  identityKey: string;
}

export interface DeclarationResolutionContext {
  /** Schema document whose root-level namespace bindings interpret QNames. */
  lexicalSchema: Schema;
  /** Effective schema view whose declarations are visible from this context. */
  lookupSchema: Schema;
  /** Namespace assigned to declarations in the effective lookup schema. */
  targetNamespace?: string;
  /**
   * Namespace assigned to otherwise namespace-less unprefixed QNames by the
   * XSD chameleon-include transformation. Undefined outside chameleon include
   * content.
   */
  unprefixedNamespaceOverride?: string;
}

export type DeclarationProvenance = WeakMap<
  object,
  DeclarationResolutionContext
>;

function normalizedNamespace(
  namespace: string | undefined,
): string | undefined {
  return namespace || undefined;
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function registerArrayGraph(
  values: readonly unknown[],
  context: DeclarationResolutionContext,
  provenance: DeclarationProvenance,
  seenObjects: WeakSet<object>,
): void {
  for (const nested of values) {
    registerObjectGraph(nested, context, provenance, seenObjects);
  }
}

function registerRecordGraph(
  value: object,
  context: DeclarationResolutionContext,
  provenance: DeclarationProvenance,
  seenObjects: WeakSet<object>,
): void {
  for (const [key, nested] of Object.entries(value)) {
    // Linked schemas are registered deliberately below so cyclic import/include
    // graphs cannot turn provenance collection into graph recursion.
    if (key === '$imports' || key === '$includes') continue;
    registerObjectGraph(nested, context, provenance, seenObjects);
  }
}

function registerObjectGraph(
  value: unknown,
  context: DeclarationResolutionContext,
  provenance: DeclarationProvenance,
  seenObjects: WeakSet<object>,
): void {
  if (!isObject(value) || seenObjects.has(value)) return;
  seenObjects.add(value);
  if (!provenance.has(value)) provenance.set(value, context);

  if (Array.isArray(value)) {
    registerArrayGraph(value, context, provenance, seenObjects);
    return;
  }
  registerRecordGraph(value, context, provenance, seenObjects);
}

/**
 * Register declaration objects from a schema and its transitive includes.
 *
 * `lookupSchema` is the effective merged view in which those declarations are
 * generated. `lexicalSchema` remains the schema document whose root-level
 * `$xmlns` bindings interpret QName-bearing attributes. Objects are reused by
 * include merging, so object identity preserves that distinction without
 * changing W3C schema shapes.
 */
export interface SchemaProvenanceRegistration {
  schema: Schema;
  lookupSchema: Schema;
  targetNamespace: string | undefined;
  provenance: DeclarationProvenance;
  seenSchemas: Set<Schema>;
  seenObjects?: WeakSet<object>;
}

export function registerSchemaProvenance(
  input: SchemaProvenanceRegistration,
): void {
  const {
    schema,
    lookupSchema,
    targetNamespace,
    provenance,
    seenSchemas,
    seenObjects = new WeakSet<object>(),
  } = input;
  if (seenSchemas.has(schema)) return;
  seenSchemas.add(schema);

  const effectiveNamespace = normalizedNamespace(targetNamespace);
  const schemaNamespace = normalizedNamespace(schema.targetNamespace);
  const context: DeclarationResolutionContext = {
    lexicalSchema: schema,
    lookupSchema,
    targetNamespace: effectiveNamespace,
    unprefixedNamespaceOverride:
      schemaNamespace === undefined ? effectiveNamespace : undefined,
  };
  if (!provenance.has(schema)) provenance.set(schema, context);

  // Register includes before the schema's own object graph. In a pre-resolved
  // composite the merged root arrays already contain include-owned declaration
  // objects; the more specific include document must win that first-write
  // provenance before the composite root context is registered.
  for (const included of schema.$includes ?? []) {
    registerSchemaProvenance({
      ...input,
      schema: included,
      seenObjects,
    });
  }

  for (const [key, value] of Object.entries(schema)) {
    if (key === '$imports' || key === '$includes') continue;
    registerObjectGraph(value, context, provenance, seenObjects);
  }
}

export function copyDeclarationProvenance(
  provenance: DeclarationProvenance,
  target: object,
  source: object,
): void {
  const context = provenance.get(source);
  if (context) provenance.set(target, context);
}

type ParsedTypeQName = ParsedSchemaQName;

export interface TypeReferenceResolution {
  kind: 'builtin' | 'simple' | 'complex';
  localName: string;
  namespaceUri?: string;
  identity: string;
  declaration?:
    TopLevelSimpleType | TopLevelComplexType | { readonly name?: string };
  declarationSchema?: Schema;
  imported?: ImportedTypeInfo;
  tsTypeName(): string;
}

export interface TypeReferenceResolverInput {
  rootSchema: Schema;
  rootContext: DeclarationResolutionContext;
  provenance: DeclarationProvenance;
  importedTypes: ReadonlyMap<string, readonly ImportedTypeInfo[]>;
  importedTypesByLocalName: ReadonlyMap<string, readonly ImportedTypeInfo[]>;
  simpleTypeTsName(localName: string): string;
  complexTypeTsName(localName: string): string;
  useImportedType(imported: ImportedTypeInfo): string;
}

export interface TypeReferenceResolver {
  resolve(reference: string, owner?: object): TypeReferenceResolution;
}

function unprefixedBuiltInTypeName(qname: ParsedTypeQName): string | undefined {
  const builtIn = XSD_BUILT_IN_TYPES[qname.localName];
  if (!builtIn) return undefined;
  // An unprefixed QName in a non-XSD default namespace is an expanded name
  // in that namespace, not an XML Schema built-in. When no default namespace
  // is in scope, keep the package's historical incomplete-input shorthand.
  if (qname.namespaceUri === undefined) return builtIn;
  return qname.namespaceUri === XSD_NAMESPACE ? builtIn : undefined;
}

function legacyUnboundXsdPrefix(qname: ParsedTypeQName): boolean {
  if (qname.namespaceKnown) return false;
  return qname.prefix === 'xs' || qname.prefix === 'xsd';
}

function prefixedBuiltInTypeName(qname: ParsedTypeQName): string | undefined {
  const builtIn = XSD_BUILT_IN_TYPES[qname.localName];
  if (!builtIn) return undefined;
  if (qname.namespaceUri === XSD_NAMESPACE) return builtIn;

  // Most in-memory schema fixtures historically omitted the xs/xsd binding.
  // Preserve that input convention; a nonstandard prefix bound elsewhere is
  // not treated as the XML Schema namespace.
  return legacyUnboundXsdPrefix(qname) ? builtIn : undefined;
}

function builtInTypeName(qname: ParsedTypeQName): string | undefined {
  return qname.prefix
    ? prefixedBuiltInTypeName(qname)
    : unprefixedBuiltInTypeName(qname);
}

function localDeclarationResolution(
  kind: 'simple' | 'complex',
  declaration: TopLevelSimpleType | TopLevelComplexType,
  qname: ParsedTypeQName,
  input: TypeReferenceResolverInput,
  lookupSchema: Schema,
): TypeReferenceResolution {
  return {
    kind,
    localName: qname.localName,
    namespaceUri: qname.namespaceUri,
    identity: expandedQNameKey(qname.namespaceUri, qname.localName),
    declaration,
    declarationSchema: lookupSchema,
    tsTypeName: () =>
      kind === 'simple'
        ? input.simpleTypeTsName(qname.localName)
        : input.complexTypeTsName(qname.localName),
  };
}

function findLocalTypeDeclaration<T extends { readonly name?: string }>(
  declarations: readonly T[] | undefined,
  qname: ParsedTypeQName,
  input: TypeReferenceResolverInput,
  requireExpandedNamespace: boolean,
): T | undefined {
  return declarations?.find(
    (declaration) =>
      declaration.name === qname.localName &&
      (!requireExpandedNamespace ||
        declarationMatchesExpandedNamespace(declaration, qname, input)),
  );
}

function localTypeResolution(
  qname: ParsedTypeQName,
  input: TypeReferenceResolverInput,
  lookupSchema: Schema,
  requireExpandedNamespace = false,
): TypeReferenceResolution | undefined {
  const simple = findLocalTypeDeclaration(
    lookupSchema.simpleType,
    qname,
    input,
    requireExpandedNamespace,
  );
  if (simple) {
    return localDeclarationResolution(
      'simple',
      simple,
      qname,
      input,
      lookupSchema,
    );
  }

  const complex = findLocalTypeDeclaration(
    lookupSchema.complexType,
    qname,
    input,
    requireExpandedNamespace,
  );
  if (!complex) return undefined;
  return localDeclarationResolution(
    'complex',
    complex,
    qname,
    input,
    lookupSchema,
  );
}

function declarationMatchesExpandedNamespace(
  declaration: object,
  qname: ParsedTypeQName,
  input: TypeReferenceResolverInput,
): boolean {
  const context = provenanceContextForObject(declaration, input);
  // Manually constructed schema objects predate provenance capture. Preserve
  // their legacy local lookup; provenance-bearing composite schemas are strict.
  if (!context) return true;
  return context.targetNamespace === qname.namespaceUri;
}

function singleImportedCandidate(
  candidates: readonly ImportedTypeInfo[] | undefined,
  qname: ParsedTypeQName,
): ImportedTypeInfo | undefined {
  if (!candidates || candidates.length === 0) return undefined;
  if (candidates.length > 1) {
    throw new Error(
      `Cannot generate TypeScript interfaces: type reference "${qname.raw}" is ambiguous because multiple imported schemas declare "${qname.localName}" in the same namespace.`,
    );
  }
  return candidates[0];
}

function importedResolution(
  imported: ImportedTypeInfo,
  qname: ParsedTypeQName,
  input: TypeReferenceResolverInput,
): TypeReferenceResolution {
  return {
    kind: imported.kind,
    localName: imported.localName,
    namespaceUri: imported.namespaceUri,
    identity: imported.identityKey,
    declaration: imported.declaration,
    declarationSchema: imported.schema,
    imported,
    tsTypeName: () => input.useImportedType(imported),
  };
}

function unresolved(reference: string): never {
  throw new Error(
    `Cannot generate TypeScript interfaces: type reference "${reference}" could not be resolved in the schema or its transitive import/include closure. Import the declaring schema or correct the reference.`,
  );
}

function provenanceContextForObject(
  owner: object,
  input: TypeReferenceResolverInput,
): DeclarationResolutionContext | undefined {
  // resolveSchema creates new element objects when expanding substitution
  // groups. Those objects are generated from foreign declarations but are not
  // object-identical to them; prefer the recorded origin's provenance over
  // the composite root context assigned to the clone itself.
  const origin = resolvedDeclarationOrigin(input.rootSchema, owner);
  if (origin && origin !== owner) {
    const originContext = input.provenance.get(origin);
    if (originContext) return originContext;
  }
  return input.provenance.get(owner);
}

function contextForOwner(
  owner: object | undefined,
  input: TypeReferenceResolverInput,
): DeclarationResolutionContext {
  if (!owner) return input.rootContext;
  return provenanceContextForObject(owner, input) ?? input.rootContext;
}

function preMergedLocalTypeResolution(
  qname: ParsedTypeQName,
  input: TypeReferenceResolverInput,
  imported: ImportedTypeInfo | undefined,
): TypeReferenceResolution | undefined {
  const local = localTypeResolution(qname, input, input.rootSchema, true);
  if (!local) return undefined;

  // resolveSchema historically produces a composite effective schema in which
  // foreign declarations are copied into the root declaration arrays. When the
  // exact imported declaration is the same object, that composite declaration
  // is the only usable representation. A distinct local declaration never
  // shadows an exact foreign import candidate or supplies a missing one.
  const localDeclaration = local.declaration;
  if (!localDeclaration) return undefined;
  const localOrigin = resolvedDeclarationOrigin(
    input.rootSchema,
    localDeclaration,
  );
  if (!imported) return undefined;
  return isResolvedDeclarationInstance(
    localDeclaration,
    localOrigin,
    imported.declaration,
  )
    ? local
    : undefined;
}

function isResolvedDeclarationInstance(
  localDeclaration: object,
  localOrigin: object | undefined,
  importedDeclaration: object,
): boolean {
  if (localDeclaration === importedDeclaration) return true;
  return localOrigin === importedDeclaration;
}

function resolveExactTypeReference(
  qname: ParsedTypeQName,
  context: DeclarationResolutionContext,
  input: TypeReferenceResolverInput,
): TypeReferenceResolution | undefined {
  if (
    context.lookupSchema === input.rootSchema &&
    context.targetNamespace === qname.namespaceUri
  ) {
    const local = localTypeResolution(qname, input, context.lookupSchema, true);
    if (local) return local;
  }

  const imported = singleImportedCandidate(
    input.importedTypes.get(
      expandedQNameKey(qname.namespaceUri, qname.localName),
    ),
    qname,
  );
  const preMerged = preMergedLocalTypeResolution(qname, input, imported);
  if (preMerged) return preMerged;
  if (imported) return importedResolution(imported, qname, input);
  return undefined;
}

function requiresChameleonNamespaceAdjustment(
  qname: ParsedTypeQName,
  context: DeclarationResolutionContext,
): boolean {
  if (qname.prefix) return false;
  if (qname.namespaceUri !== undefined) return false;
  return context.unprefixedNamespaceOverride !== undefined;
}

function applyChameleonNamespaceAdjustment(
  qname: ParsedTypeQName,
  context: DeclarationResolutionContext,
): ParsedTypeQName {
  if (!requiresChameleonNamespaceAdjustment(qname, context)) return qname;
  return {
    ...qname,
    namespaceUri: context.unprefixedNamespaceOverride,
    explicitlyNamespaced: true,
    chameleonAdjusted: true,
  };
}

function resolveUnqualifiedTypeReference(
  qname: ParsedTypeQName,
  context: DeclarationResolutionContext,
  input: TypeReferenceResolverInput,
): TypeReferenceResolution | undefined {
  // Historical in-memory schema objects commonly omit a default namespace even
  // when their targetNamespace is set. Preserve local-name compatibility for
  // unqualified references, while exact qualified references remain strict.
  if (context.lookupSchema === input.rootSchema) {
    const local = localTypeResolution(qname, input, context.lookupSchema);
    if (local) return local;
  }

  const noNamespace = singleImportedCandidate(
    input.importedTypes.get(expandedQNameKey(undefined, qname.localName)),
    qname,
  );
  if (noNamespace) return importedResolution(noNamespace, qname, input);

  const byLocalName = input.importedTypesByLocalName.get(qname.localName);
  if (!byLocalName || byLocalName.length === 0) return undefined;
  const candidate = singleImportedCandidate(byLocalName, qname);
  return candidate ? importedResolution(candidate, qname, input) : undefined;
}

function builtinResolution(
  qname: ParsedTypeQName,
  builtIn: string,
): TypeReferenceResolution {
  return {
    kind: 'builtin',
    localName: qname.localName,
    namespaceUri: qname.namespaceUri,
    identity: expandedQNameKey(XSD_NAMESPACE, qname.localName),
    tsTypeName: () => builtIn,
  };
}

function allowedBuiltIn(
  qname: ParsedTypeQName,
  builtIn: string | undefined,
): string | undefined {
  if (!builtIn) return undefined;
  if (qname.chameleonAdjusted) return undefined;
  return builtIn;
}

interface NamespaceTypeResolutionInput {
  reference: string;
  qname: ParsedTypeQName;
  context: DeclarationResolutionContext;
  input: TypeReferenceResolverInput;
  builtIn: string | undefined;
}

function resolveLegacyUnboundPrefix(
  resolution: NamespaceTypeResolutionInput,
): TypeReferenceResolution {
  const { reference, qname, context, input, builtIn } = resolution;
  if (context.lexicalSchema.$xmlns) {
    throw new Error(
      `Cannot generate TypeScript interfaces: type reference "${reference}" uses unbound namespace prefix "${qname.prefix}". Declare the prefix in schema $xmlns.`,
    );
  }

  // Schema objects constructed directly in TypeScript predate $xmlns and
  // often omit all bindings. Treat a completely absent binding map as
  // incomplete input. Built-ins keep their historical xs/xsd shorthand;
  // other references use the legacy local-name fallback below.
  const allowed = allowedBuiltIn(qname, builtIn);
  if (allowed) return builtinResolution(qname, allowed);

  const legacyQName: ParsedTypeQName = {
    ...qname,
    namespaceUri: undefined,
    explicitlyNamespaced: false,
    chameleonAdjusted: false,
  };
  return (
    resolveUnqualifiedTypeReference(legacyQName, context, input) ??
    unresolved(reference)
  );
}

function resolveNamespaceQName(
  resolution: NamespaceTypeResolutionInput,
): TypeReferenceResolution {
  const { reference, qname, context, input, builtIn } = resolution;
  const documentedNoNamespace = isDocumentedNoNamespaceQName(
    qname,
    context.lexicalSchema,
  );
  const initialBuiltIn = documentedNoNamespace
    ? undefined
    : allowedBuiltIn(qname, builtIn);
  if (initialBuiltIn) return builtinResolution(qname, initialBuiltIn);

  const resolved =
    qname.explicitlyNamespaced || documentedNoNamespace
      ? resolveExactTypeReference(qname, context, input)
      : resolveUnqualifiedTypeReference(qname, context, input);
  if (resolved) return resolved;
  return unresolved(reference);
}

function resolveTypeReferenceWithInput(
  reference: string,
  owner: object | undefined,
  input: TypeReferenceResolverInput,
): TypeReferenceResolution {
  const context = contextForOwner(owner, input);
  const qname = applyChameleonNamespaceAdjustment(
    parseSchemaQName(reference, context.lexicalSchema),
    context,
  );
  const builtIn = builtInTypeName(qname);

  if (qname.prefix && !qname.namespaceKnown) {
    return resolveLegacyUnboundPrefix({
      reference,
      qname,
      context,
      input,
      builtIn,
    });
  }
  return resolveNamespaceQName({ reference, qname, context, input, builtIn });
}

/** Create the shared QName-aware resolver used by every codegen reference site. */
export function createTypeReferenceResolver(
  input: TypeReferenceResolverInput,
): TypeReferenceResolver {
  return {
    resolve: (reference, owner) =>
      resolveTypeReferenceWithInput(reference, owner, input),
  };
}
