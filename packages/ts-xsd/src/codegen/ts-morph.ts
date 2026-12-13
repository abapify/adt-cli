/**
 * Schema to ts-morph SourceFile converter
 *
 * Converts XSD schemas directly to ts-morph SourceFiles with TypeScript interfaces.
 *
 * Features:
 * - schemaToSourceFile: Convert schema to ts-morph SourceFile with interfaces
 *   - If schema has schemaLocation imports -> uses loader to load them
 *   - If schema has $imports -> generates import statements and extends
 * - flattenType: Flatten a type from a SourceFile into a new file with inline types
 */

import {
  Project,
  SourceFile,
  Type,
  TypeChecker,
  Node,
  Symbol as TsSymbol,
} from 'ts-morph';
import { resolveElementReference } from './element-ref-resolver';
import { mergeIncludedDeclarations } from './include-merger';
import {
  createTypeNameRegistry,
  toInterfaceName,
  type TypeNameRegistry,
} from './type-name-registry';
import { collectSimpleContentProperties } from './simple-content';
import { expandedQNameKey } from '../xsd/qname';
import {
  copyDeclarationProvenance,
  createTypeReferenceResolver,
  registerSchemaProvenance,
  type DeclarationProvenance,
  type DeclarationResolutionContext,
  type ImportedTypeInfo,
  type TypeReferenceResolver,
} from './type-reference-resolver';
import type {
  Schema,
  TopLevelComplexType,
  TopLevelSimpleType,
  LocalComplexType,
  LocalElement,
  LocalAttribute,
  LocalSimpleType,
  ExplicitGroup,
  ComplexContentExtension,
  SimpleContentExtension,
  SimpleContentRestriction,
} from '../xsd/types';
// =============================================================================
// Public Types
// =============================================================================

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

export interface SchemaToSourceFileOptions {
  /** Custom root type name. Pass null to disable root type generation. */
  rootTypeName?: string | null;
  /** Add JSDoc comments */
  addJsDoc?: boolean;
  /** Existing project to use */
  project?: Project;
  /** Base path for loading schemaLocation imports */
  basePath?: string;
  /**
   * Resolver function for loading schemas by schemaLocation.
   * If provided, will be called for each `import` element with a schemaLocation.
   * The resolved schemas will be processed like $imports.
   */
  schemaLocationResolver?: SchemaLocationResolver;
}

export interface SchemaSourceFileResult {
  /** The ts-morph Project */
  project: Project;
  /** The generated SourceFile with all interfaces */
  sourceFile: SourceFile;
  /** The root type name (e.g., "DiscoverySchema") */
  rootTypeName: string | undefined;
}

// =============================================================================
// Helpers
// =============================================================================

function propertyName(name: string): string {
  return /^[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*$/u.test(name)
    ? name
    : JSON.stringify(name);
}

function deriveRootTypeName(filename: string | undefined): string | undefined {
  if (!filename) return undefined;
  const baseName = filename.replace(/\.xsd$/, '').replace(/^.*\//, '');
  const pascalCase = baseName.charAt(0).toUpperCase() + baseName.slice(1);
  return `${pascalCase}Schema`;
}

// =============================================================================
// schemaToSourceFile - Main Entry Point
// =============================================================================

/**
 * Convert a schema to a ts-morph SourceFile with TypeScript interfaces.
 *
 * - If schema has `import` with schemaLocation -> loads and processes them
 * - If schema has `$imports` (already linked) -> generates import statements with extends
 */
export function schemaToSourceFile(
  schema: Schema,
  options: SchemaToSourceFileOptions = {},
): SchemaSourceFileResult {
  const project =
    options.project ?? new Project({ useInMemoryFileSystem: true });
  // Only derive rootTypeName if explicitly requested or not explicitly disabled
  // Pass rootTypeName: undefined to disable, or omit to auto-derive
  const rootTypeName =
    options.rootTypeName === undefined
      ? deriveRootTypeName(schema.$filename)
      : options.rootTypeName; // null or explicit name
  const filename = `${
    schema.$filename?.replace('.xsd', '') || 'schema'
  }.types.ts`;
  const sourceFile = project.createSourceFile(filename, '', {
    overwrite: true,
  });

  const effectiveSchema = mergeIncludedDeclarations(schema);
  const ctx: GeneratorContext = {
    schema: effectiveSchema,
    sourceFile,
    project,
    generatedTypes: new Set<string>(),
    addJsDoc: options.addJsDoc,
    basePath: options.basePath,
    importedTypes: new Map<string, ImportedTypeInfo[]>(),
    importedTypesByLocalName: new Map<string, ImportedTypeInfo[]>(),
    usedImportedTypes: new Map<string, UsedImportedType>(),
    typeNames: createTypeNameRegistry(effectiveSchema),
    declarationProvenance: new WeakMap<object, DeclarationResolutionContext>(),
    provenanceSchemas: new Set<Schema>(),
    rootContext: {
      lexicalSchema: schema,
      lookupSchema: effectiveSchema,
      targetNamespace: effectiveSchema.targetNamespace || undefined,
    },
  };
  // Track types from schemaLocation imports and linked $imports before root
  // provenance. Pre-resolved composite schemas object-share foreign
  // declarations in root arrays; first-write object provenance must preserve
  // the foreign lexical document for those shared objects rather than
  // reinterpret their QNames with root bindings.
  trackSchemaImports(effectiveSchema, options, ctx);

  registerSchemaProvenance({
    schema,
    lookupSchema: effectiveSchema,
    targetNamespace: effectiveSchema.targetNamespace,
    provenance: ctx.declarationProvenance,
    seenSchemas: ctx.provenanceSchemas,
  });

  // Generate interfaces and type aliases for all schema declarations
  generateSchemaTypes(effectiveSchema, ctx);

  // Generate root schema type from elements
  if (rootTypeName) {
    generateRootType(rootTypeName, ctx);
  }

  // Add import statements for imported types
  addImportStatements(ctx);

  sourceFile.formatText();

  return {
    project,
    sourceFile,
    rootTypeName: rootTypeName ?? undefined,
  };
}

/** Track types referenced from schemaLocation imports and linked $imports. */
function trackSchemaImports(
  schema: Schema,
  options: SchemaToSourceFileOptions,
  ctx: GeneratorContext,
): void {
  // Process schemaLocation imports via resolver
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

  // Process $imports - track types from already-linked schemas
  if (schema.$imports) {
    for (const importedSchema of schema.$imports) {
      trackImportedTypes(importedSchema, ctx);
    }
  }
}

/** Resolve one schemaLocation import and track its types. */
function trackSchemaLocationImport(
  imp: { schemaLocation?: string },
  resolver: SchemaLocationResolver,
  basePath: string | undefined,
  ctx: GeneratorContext,
): void {
  if (!imp.schemaLocation) return;

  const resolvedSchema = resolver(imp.schemaLocation, basePath);
  if (resolvedSchema) {
    trackImportedTypes(resolvedSchema, ctx);
  }
}

/** Generate interfaces and type aliases for all schema declarations. */
function generateSchemaTypes(schema: Schema, ctx: GeneratorContext): void {
  // Generate interfaces for all complex types
  for (const ct of schema.complexType ?? []) {
    if (ct.name) {
      generateInterface(ct.name, ct, ctx);
    }
  }

  // Generate interfaces for root elements with inline complexType
  for (const el of schema.element ?? []) {
    if (el.name && el.complexType) {
      // Generate interface for inline complexType (e.g., AbapGitType from abapGit element)
      generateInterface(
        el.name,
        el.complexType,
        ctx,
        inlineTypeTsName(el.name, ctx),
      );
    }
  }

  // Generate type aliases for all simple types
  for (const st of schema.simpleType ?? []) {
    if (st.name) {
      generateSimpleType(st.name, st, ctx);
    }
  }
}

// =============================================================================
// flattenType - Flatten a type into a new file
// =============================================================================

export interface FlattenTypeOptions {
  /** Output filename */
  filename?: string;
  /** Additional source files to include for resolving imports (e.g., base type files) */
  additionalSourceFiles?: SourceFile[];
}

/**
 * Flatten a type from a SourceFile into a new file with all nested types inlined.
 *
 * @param sourceFile - The source file containing the type
 * @param typeName - Name of the type to flatten
 * @param options - Options
 * @returns New SourceFile with the flattened type
 */
export function flattenType(
  sourceFile: SourceFile,
  typeName: string,
  options: FlattenTypeOptions = {},
): SourceFile {
  const project = sourceFile.getProject();

  // Add additional source files to the project for cross-file type resolution
  if (options.additionalSourceFiles) {
    for (const additionalFile of options.additionalSourceFiles) {
      // Copy the content to the same project so types can be resolved
      const existingFile = project.getSourceFile(additionalFile.getFilePath());
      if (!existingFile) {
        project.createSourceFile(
          additionalFile.getFilePath(),
          additionalFile.getFullText(),
          { overwrite: true },
        );
      }
    }
  }

  const checker = project.getTypeChecker();

  // Find the type alias or interface
  const typeAlias = sourceFile.getTypeAlias(typeName);
  const iface = sourceFile.getInterface(typeName);
  const node = typeAlias ?? iface;

  if (!node) {
    throw new Error(`Type "${typeName}" not found in source file`);
  }

  const type = node.getType();
  const flattened = expandTypeToString(type, checker, node);

  const outputFilename =
    options.filename ?? `${typeName.toLowerCase()}.flattened.ts`;
  const flatFile = project.createSourceFile(outputFilename, '', {
    overwrite: true,
  });

  flatFile.addTypeAlias({
    name: typeName,
    isExported: true,
    type: flattened,
  });

  flatFile.formatText();
  return flatFile;
}

// =============================================================================
// Type Expansion (for flattenType)
// =============================================================================

/**
 * Check if a type is a primitive that shouldn't be expanded.
 */
export function isPrimitiveType(type: Type): boolean {
  return (
    type.isString() ||
    type.isNumber() ||
    type.isBoolean() ||
    type.isUndefined() ||
    type.isNull() ||
    type.isUnknown() ||
    type.isStringLiteral() ||
    type.isNumberLiteral() ||
    type.isBooleanLiteral() ||
    type.isAny() ||
    type.isNever() ||
    type.isVoid()
  );
}

/**
 * Expand a type's string index signature (e.g. from xs:any wildcards)
 * to a `[key: string]: T;` line, or null when absent.
 */
function expandIndexSignature(
  type: Type,
  checker: TypeChecker,
  context: Node,
  indent: string,
  visited: Set<string>,
): string | null {
  const stringIndexType = type.getStringIndexType();
  if (!stringIndexType) return null;
  const expandedIndex = expandTypeToString(
    stringIndexType,
    checker,
    context,
    indent + '  ',
    visited,
  );
  return `${indent}  [key: string]: ${expandedIndex};`;
}

/**
 * Expand a type's named properties (and any index signature) into an
 * object-literal string. Caller handles cycle detection via `visited`.
 */
function expandObjectLiteral(
  type: Type,
  props: TsSymbol[],
  checker: TypeChecker,
  context: Node,
  indent: string,
  visited: Set<string>,
): string {
  const lines: string[] = ['{'];
  for (const prop of props) {
    let name = prop.getName();

    // Handle namespaced property names like "xml: base" -> "base"
    // These come from XSD attribute references like xml:base
    if (name.includes(': ')) {
      name = name.split(': ').pop() ?? name;
    }

    const declarations = prop.getDeclarations();
    const declNode = declarations[0] ?? context;
    const propType = checker.getTypeOfSymbolAtLocation(prop, declNode);
    const optional = prop.isOptional() ? '?' : '';
    const expanded = expandTypeToString(
      propType,
      checker,
      context,
      indent + '  ',
      visited,
    );
    lines.push(`${indent}  ${propertyName(name)}${optional}: ${expanded};`);
  }

  // Preserve index signatures (e.g. [key: string]: unknown from xs:any)
  const indexLine = expandIndexSignature(
    type,
    checker,
    context,
    indent,
    visited,
  );
  if (indexLine) lines.push(indexLine);

  lines.push(`${indent}}`);
  return lines.join('\n');
}

/**
 * Recursively expand a type to an inline string representation.
 * Fully inlines all types - no import() statements in output.
 */
export function expandTypeToString(
  type: Type,
  checker: TypeChecker,
  context: Node,
  indent = '',
  visited = new Set<string>(),
): string {
  if (isPrimitiveType(type)) {
    return type.getText();
  }

  if (type.isArray()) {
    const elementType = type.getArrayElementType();
    if (elementType) {
      return `${expandTypeToString(
        elementType,
        checker,
        context,
        indent,
        visited,
      )}[]`;
    }
    return 'unknown[]';
  }

  if (type.isUnion()) {
    return expandUnionType(type, checker, context, indent, visited);
  }

  if (type.isIntersection()) {
    return type
      .getIntersectionTypes()
      .map((t) => expandTypeToString(t, checker, context, indent, visited))
      .join(' & ');
  }

  // Get properties and expand them
  const props = type.getProperties();
  if (props.length > 0) {
    return expandPropsObject(type, props, checker, context, indent, visited);
  }

  // Type with only an index signature (no named properties)
  const indexLine = expandIndexSignature(
    type,
    checker,
    context,
    indent,
    visited,
  );
  if (indexLine) {
    return `{\n${indexLine}\n${indent}}`;
  }

  // For types without properties, check if getText() returns an import() - if so, try to expand
  const textRepr = type.getText();
  if (textRepr.includes('import(')) {
    return expandImportType(type, textRepr, checker, context, indent, visited);
  }

  return textRepr;
}

/** Expand a union type to a `A | B | ...` string. */
function expandUnionType(
  type: Type,
  checker: TypeChecker,
  context: Node,
  indent: string,
  visited: Set<string>,
): string {
  const unionTypes = type.getUnionTypes();
  if (unionTypes.every((t) => isPrimitiveType(t))) {
    // All primitives - but check if getText() returns import() reference
    const textRepr = type.getText();
    if (textRepr.includes('import(')) {
      // Expand each union member individually to avoid import() in output
      return unionTypes.map((t) => t.getText()).join(' | ');
    }
    return textRepr;
  }
  return unionTypes
    .map((t) => expandTypeToString(t, checker, context, indent, visited))
    .join(' | ');
}

/** Expand a type's properties into an object literal with cycle detection. */
function expandPropsObject(
  type: Type,
  props: TsSymbol[],
  checker: TypeChecker,
  context: Node,
  indent: string,
  visited: Set<string>,
): string {
  // Get a stable type identifier for cycle detection
  const symbol = type.getSymbol() ?? type.getAliasSymbol();
  const typeId = symbol?.getName() ?? type.getText();

  // Check for cycles ONLY when we're about to expand properties
  // This prevents infinite recursion on self-referential types
  if (visited.has(typeId)) {
    return 'unknown';
  }

  // Clone visited set and add current type for this expansion branch
  const newVisited = new Set(visited);
  newVisited.add(typeId);

  return expandObjectLiteral(type, props, checker, context, indent, newVisited);
}

/**
 * Try to expand a type whose text form is an import() reference:
 * look up the named type in the project, else expand base types,
 * else return unknown to avoid import() in output.
 */
function expandImportType(
  type: Type,
  textRepr: string,
  checker: TypeChecker,
  context: Node,
  indent: string,
  visited: Set<string>,
): string {
  // Extract the type name from import("...").TypeName
  const match = /import\([^)]+\)\.(\w+)/.exec(textRepr);
  if (match) {
    const expanded = expandNamedTypeReference(
      match[1],
      checker,
      context,
      indent,
      visited,
    );
    if (expanded) return expanded;
  }

  // Try base types as fallback - but track the type text to prevent cycles
  const baseTypes = type.getBaseTypes();
  if (baseTypes.length > 0) {
    const newVisited = new Set(visited);
    newVisited.add(textRepr); // Use textRepr as cycle key
    return expandTypeToString(
      baseTypes[0],
      checker,
      context,
      indent,
      newVisited,
    );
  }
  // If still no properties, return unknown to avoid import() in output
  return 'unknown';
}

/**
 * Look up a named type reference in all source files of the project and
 * expand it, or return undefined when it cannot be found.
 */
function expandNamedTypeReference(
  typeName: string,
  checker: TypeChecker,
  context: Node,
  indent: string,
  visited: Set<string>,
): string | undefined {
  // Look up the type alias in all source files in the project
  const project = context.getSourceFile().getProject();
  for (const sf of project.getSourceFiles()) {
    const typeAlias = sf.getTypeAlias(typeName);
    if (typeAlias) {
      const typeNode = typeAlias.getTypeNode();
      if (typeNode) {
        // Return the raw type text (e.g., "'active' | 'inactive' | 'pending'")
        return typeNode.getText();
      }
    }
    // Also check interfaces
    const iface = sf.getInterface(typeName);
    if (iface) {
      // Check for cycles before expanding interface
      if (visited.has(typeName)) {
        return 'unknown';
      }
      // For interfaces, expand their properties with cycle tracking
      const ifaceType = iface.getType();
      const newVisited = new Set(visited);
      newVisited.add(typeName);
      return expandTypeToString(
        ifaceType,
        checker,
        context,
        indent,
        newVisited,
      );
    }
  }
  return undefined;
}

// =============================================================================
// Internal Types
// =============================================================================

interface UsedImportedType {
  imported: ImportedTypeInfo;
  bindingName: string;
}

interface GeneratorContext {
  schema: Schema;
  sourceFile: SourceFile;
  project: Project;
  generatedTypes: Set<string>;
  addJsDoc?: boolean;
  basePath?: string;
  /** Expanded-QName key -> candidates; multiple distinct candidates are ambiguous. */
  importedTypes: Map<string, ImportedTypeInfo[]>;
  /** Legacy compatibility index for unqualified references in incomplete schema objects. */
  importedTypesByLocalName: Map<string, ImportedTypeInfo[]>;
  usedImportedTypes: Map<string, UsedImportedType>;
  typeNames: TypeNameRegistry;
  declarationProvenance: DeclarationProvenance;
  provenanceSchemas: Set<Schema>;
  rootContext: DeclarationResolutionContext;
  typeResolver?: TypeReferenceResolver;
}

function stripNsPrefix(name: string): string {
  const idx = name.indexOf(':');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function simpleTypeTsName(name: string, ctx: GeneratorContext): string {
  return ctx.typeNames.simpleTypes.get(name) ?? toInterfaceName(name);
}

function complexTypeTsName(name: string, ctx: GeneratorContext): string {
  return ctx.typeNames.complexTypes.get(name) ?? toInterfaceName(name);
}

function inlineTypeTsName(name: string, ctx: GeneratorContext): string {
  return ctx.typeNames.inlineTypes.get(name) ?? toInterfaceName(name);
}

// =============================================================================
// Internal: Import Tracking
// =============================================================================

interface TypeDeclarationTracking {
  declarations: readonly { name?: string }[];
  generatedNames: ReadonlyMap<string, string>;
  schemaName: string;
  schema: Schema;
  kind: 'complex' | 'simple';
  ctx: GeneratorContext;
}

function addImportedTypeCandidate(
  map: Map<string, ImportedTypeInfo[]>,
  key: string,
  candidate: ImportedTypeInfo,
): void {
  const candidates = map.get(key) ?? [];
  const alreadyTracked = candidates.some(
    (existing) =>
      existing.schema === candidate.schema &&
      existing.declaration === candidate.declaration &&
      existing.kind === candidate.kind,
  );
  if (!alreadyTracked) candidates.push(candidate);
  map.set(key, candidates);
}

function trackTypeDeclarations(input: TypeDeclarationTracking): void {
  const namespaceUri = input.schema.targetNamespace || undefined;
  for (const declaration of input.declarations) {
    if (!declaration.name) continue;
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
  ctx: GeneratorContext,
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
  ctx: GeneratorContext,
  seen = new Set<Schema>(),
): void {
  if (seen.has(importedSchema)) return;
  seen.add(importedSchema);

  const schemaName = importedSchema.$filename?.replace('.xsd', '') ?? 'unknown';
  const effectiveImportedSchema = mergeIncludedDeclarations(importedSchema);
  registerSchemaProvenance({
    schema: importedSchema,
    lookupSchema: effectiveImportedSchema,
    targetNamespace: effectiveImportedSchema.targetNamespace,
    provenance: ctx.declarationProvenance,
    seenSchemas: ctx.provenanceSchemas,
  });
  trackDeclaredTypeNames(effectiveImportedSchema, schemaName, ctx);

  // Cyclic XSD imports are invalid for many validators but occur in loose
  // fixtures; type tracking must not recurse forever.
  for (const nested of importedSchema.$imports ?? []) {
    trackImportedTypes(nested, ctx, seen);
  }
}

function localGeneratedTypeNames(ctx: GeneratorContext): Set<string> {
  return new Set([
    ...ctx.typeNames.simpleTypes.values(),
    ...ctx.typeNames.complexTypes.values(),
  ]);
}

function useImportedType(
  imported: ImportedTypeInfo,
  ctx: GeneratorContext,
): string {
  const existing = ctx.usedImportedTypes.get(imported.identityKey);
  if (existing) return existing.bindingName;

  const unavailableNames = localGeneratedTypeNames(ctx);
  for (const used of ctx.usedImportedTypes.values()) {
    unavailableNames.add(used.bindingName);
  }

  let bindingName = imported.interfaceName;
  if (unavailableNames.has(bindingName)) {
    const baseName = `${imported.interfaceName}Import`;
    bindingName = baseName;
    let suffix = 2;
    while (unavailableNames.has(bindingName)) {
      bindingName = `${baseName}${suffix}`;
      suffix += 1;
    }
  }

  ctx.usedImportedTypes.set(imported.identityKey, { imported, bindingName });
  return bindingName;
}

function addImportStatements(ctx: GeneratorContext): void {
  const importsBySchema = new Map<string, Map<string, UsedImportedType>>();

  for (const [typeName, used] of ctx.usedImportedTypes) {
    let types = importsBySchema.get(used.imported.schemaName);
    if (!types) {
      types = new Map();
      importsBySchema.set(used.imported.schemaName, types);
    }
    types.set(typeName, used);
  }

  for (const [schemaName, types] of importsBySchema) {
    const specifiers = Array.from(types.values()).sort((a, b) =>
      a.bindingName.localeCompare(b.bindingName, 'en'),
    );
    ctx.sourceFile.addImportDeclaration({
      moduleSpecifier: `./${schemaName}.types`,
      namedImports: specifiers.map((used) =>
        used.bindingName === used.imported.interfaceName
          ? used.imported.interfaceName
          : {
              name: used.imported.interfaceName,
              alias: used.bindingName,
            },
      ),
    });
  }
}

// =============================================================================
// Internal: Type Resolution
// =============================================================================

function typeReferenceResolver(ctx: GeneratorContext): TypeReferenceResolver {
  ctx.typeResolver ??= createTypeReferenceResolver({
    rootSchema: ctx.schema,
    rootContext: ctx.rootContext,
    provenance: ctx.declarationProvenance,
    importedTypes: ctx.importedTypes,
    importedTypesByLocalName: ctx.importedTypesByLocalName,
    simpleTypeTsName: (localName) => simpleTypeTsName(localName, ctx),
    complexTypeTsName: (localName) => complexTypeTsName(localName, ctx),
    useImportedType: (imported) => useImportedType(imported, ctx),
  });
  return ctx.typeResolver;
}

function resolveTypeReference(
  typeName: string,
  ctx: GeneratorContext,
  owner?: object,
) {
  return typeReferenceResolver(ctx).resolve(typeName, owner);
}

function resolveTypeName(
  typeName: string,
  ctx: GeneratorContext,
  owner?: object,
): string {
  return resolveTypeReference(typeName, ctx, owner).tsTypeName();
}

// =============================================================================
// Internal: Interface Generation
// =============================================================================

function generateInterface(
  name: string,
  ct: TopLevelComplexType | LocalComplexType,
  ctx: GeneratorContext,
  generatedInterfaceName?: string,
): void {
  const interfaceName = generatedInterfaceName ?? complexTypeTsName(name, ctx);
  if (ctx.generatedTypes.has(interfaceName)) return;
  ctx.generatedTypes.add(interfaceName);

  const properties: Array<{
    name: string;
    type: string;
    hasQuestionToken: boolean;
  }> = [];
  const extendsTypes: string[] = [];
  const hasAny = collectComplexTypeContent(ct, properties, extendsTypes, ctx);

  const interfaceDecl = ctx.sourceFile.addInterface({
    name: interfaceName,
    isExported: true,
    extends: extendsTypes.length > 0 ? extendsTypes : undefined,
    properties: properties.map((p) => ({
      name: propertyName(p.name),
      type: p.type,
      hasQuestionToken: p.hasQuestionToken,
    })),
    docs: ctx.addJsDoc
      ? [{ description: `Generated from complexType: ${name}` }]
      : undefined,
  });

  // Add index signature for xs:any wildcard
  if (hasAny) {
    interfaceDecl.addIndexSignature({
      keyName: 'key',
      keyType: 'string',
      returnType: 'unknown',
    });
  }
}

type PropertyList = Array<{
  name: string;
  type: string;
  hasQuestionToken: boolean;
}>;

function simpleContentDerivation(
  ct: TopLevelComplexType | LocalComplexType,
): SimpleContentExtension | SimpleContentRestriction | undefined {
  return ct.simpleContent?.extension ?? ct.simpleContent?.restriction;
}

function collectComplexTypeContent(
  ct: TopLevelComplexType | LocalComplexType,
  properties: PropertyList,
  extendsTypes: string[],
  ctx: GeneratorContext,
): boolean {
  if (ct.complexContent?.extension?.base) {
    return collectExtensionContent(
      ct.complexContent.extension,
      properties,
      extendsTypes,
      ctx,
    );
  }

  const derivation = simpleContentDerivation(ct);
  if (derivation) {
    collectSimpleContent(derivation, properties, ctx);
    return false;
  }

  return collectDirectContent(ct, properties, ctx);
}

function upsertAttributeProperty(
  properties: PropertyList,
  property: PropertyList[number],
): void {
  const existingIndex = properties.findIndex(
    (candidate) => candidate.name === property.name,
  );
  if (existingIndex >= 0) {
    properties[existingIndex] = property;
    return;
  }
  properties.push(property);
}

function removeAttributeProperty(properties: PropertyList, name: string): void {
  const existingIndex = properties.findIndex(
    (candidate) => candidate.name === name,
  );
  if (existingIndex >= 0) properties.splice(existingIndex, 1);
}

/** Resolve and record the base type of a complexContent extension. */
function addExtensionBaseType(
  ext: ComplexContentExtension,
  extendsTypes: string[],
  ctx: GeneratorContext,
): void {
  const resolution = resolveTypeReference(ext.base, ctx, ext);
  if (resolution.kind === 'builtin' && resolution.localName === 'anyType') {
    return;
  }
  if (resolution.kind !== 'complex') {
    throw new Error(
      `Cannot generate TypeScript interfaces: base type reference "${ext.base}" does not resolve to a complex type.`,
    );
  }

  if (!resolution.imported) {
    generateInterface(
      resolution.localName,
      resolution.declaration as TopLevelComplexType,
      ctx,
    );
  }
  extendsTypes.push(resolution.tsTypeName());
}

/** Collect properties from a complexContent extension (inheritance). */
function collectExtensionContent(
  ext: ComplexContentExtension,
  properties: PropertyList,
  extendsTypes: string[],
  ctx: GeneratorContext,
): boolean {
  addExtensionBaseType(ext, extendsTypes, ctx);

  let hasAny = false;
  if (ext.sequence)
    hasAny = collectFromGroup(ext.sequence, properties, ctx, false) || hasAny;
  if (ext.choice)
    hasAny = collectFromGroup(ext.choice, properties, ctx, true) || hasAny;
  if (ext.all)
    hasAny = collectFromGroup(ext.all, properties, ctx, false) || hasAny;
  collectAttributes(ext.attribute, properties, ctx);
  return hasAny;
}

function collectSimpleContent(
  ext: SimpleContentExtension | SimpleContentRestriction,
  properties: PropertyList,
  ctx: GeneratorContext,
): void {
  collectSimpleContentProperties(ext, properties, {
    resolveTypeReference: (reference, owner) =>
      resolveTypeReference(reference, ctx, owner),
    collectAttributes: (attributes, target) =>
      collectAttributes(attributes, target, ctx),
  });
}

/** Collect properties from direct content (no complexContent/simpleContent). */
function collectDirectContent(
  ct: TopLevelComplexType | LocalComplexType,
  properties: PropertyList,
  ctx: GeneratorContext,
): boolean {
  let hasAny = false;
  if (ct.sequence)
    hasAny = collectFromGroup(ct.sequence, properties, ctx, false) || hasAny;
  if (ct.choice)
    hasAny = collectFromGroup(ct.choice, properties, ctx, true) || hasAny;
  if (ct.all)
    hasAny = collectFromGroup(ct.all, properties, ctx, false) || hasAny;
  collectAttributes(ct.attribute, properties, ctx);

  if (ct.mixed) {
    properties.push({
      name: '_text',
      type: 'string',
      hasQuestionToken: true,
    });
  }

  // Handle group reference
  if (ct.group?.ref) {
    hasAny = collectNamedGroupRef(ct.group.ref, properties, ctx) || hasAny;
  }

  return hasAny;
}

/** Collect properties from a referenced named group (xs:group ref="..."). */
function collectNamedGroupRef(
  ref: string,
  properties: PropertyList,
  ctx: GeneratorContext,
): boolean {
  const groupName = stripNsPrefix(ref);
  const group = ctx.schema.group?.find((g) => g.name === groupName);
  if (!group) return false;

  let hasAny = false;
  if (group.sequence)
    hasAny = collectFromGroup(group.sequence, properties, ctx, false) || hasAny;
  if (group.choice)
    hasAny = collectFromGroup(group.choice, properties, ctx, true) || hasAny;
  if (group.all)
    hasAny = collectFromGroup(group.all, properties, ctx, false) || hasAny;
  return hasAny;
}

interface GroupLike {
  element?: readonly LocalElement[];
  sequence?: readonly ExplicitGroup[];
  choice?: readonly ExplicitGroup[];
  group?: readonly { ref?: string }[];
  any?: readonly { namespace?: string; processContents?: string }[];
}

function collectFromGroup(
  group: GroupLike,
  properties: Array<{ name: string; type: string; hasQuestionToken: boolean }>,
  ctx: GeneratorContext,
  forceOptional: boolean,
): boolean {
  let hasAny = false;

  for (const el of group.element ?? []) {
    addElementProperty(el, properties, ctx, forceOptional);
  }

  for (const seq of group.sequence ?? []) {
    if (collectFromGroup(seq, properties, ctx, forceOptional)) hasAny = true;
  }

  for (const ch of group.choice ?? []) {
    if (collectFromGroup(ch, properties, ctx, true)) hasAny = true;
  }

  for (const g of group.group ?? []) {
    if (g.ref && collectNamedGroup(g.ref, properties, ctx, forceOptional)) {
      hasAny = true;
    }
  }

  // Check for xs:any wildcard
  if (group.any && group.any.length > 0) {
    hasAny = true;
  }

  return hasAny;
}

/** Collect properties from a named group reference (xs:group ref="..."). */
function collectNamedGroup(
  ref: string,
  properties: Array<{ name: string; type: string; hasQuestionToken: boolean }>,
  ctx: GeneratorContext,
  forceOptional: boolean,
): boolean {
  const groupName = stripNsPrefix(ref);
  const namedGroup = ctx.schema.group?.find((gr) => gr.name === groupName);
  if (!namedGroup) return false;

  let hasAny = false;
  if (namedGroup.sequence)
    hasAny =
      collectFromGroup(namedGroup.sequence, properties, ctx, forceOptional) ||
      hasAny;
  if (namedGroup.choice)
    hasAny =
      collectFromGroup(namedGroup.choice, properties, ctx, true) || hasAny;
  if (namedGroup.all)
    hasAny =
      collectFromGroup(namedGroup.all, properties, ctx, forceOptional) ||
      hasAny;
  return hasAny;
}

function tsStringLiteral(value: string): string {
  const jsonEncoded = JSON.stringify(value).slice(1, -1);
  const singleQuoted = jsonEncoded
    .replaceAll(String.raw`\"`, '"')
    .replaceAll("'", String.raw`\'`);
  return `'${singleQuoted}'`;
}

function enumerationTypeUnion(simpleType: LocalSimpleType): string | undefined {
  const enumeration = simpleType.restriction?.enumeration;
  if (!enumeration || enumeration.length === 0) return undefined;
  return enumeration.map((e) => tsStringLiteral(e.value)).join(' | ');
}

function resolveInlineSimpleType(
  simpleType: LocalSimpleType,
  ctx: GeneratorContext,
): string {
  const base = simpleType.restriction?.base;
  if (base) {
    const baseType = resolveTypeName(
      base,
      ctx,
      simpleType.restriction ?? simpleType,
    );
    return enumerationTypeUnion(simpleType) ?? baseType;
  }
  return enumerationTypeUnion(simpleType) ?? 'string';
}

/**
 * Resolve the TypeScript type string for a local element.
 */
function resolveElementType(
  element: LocalElement,
  ctx: GeneratorContext,
): string {
  if (element.type) {
    return resolveTypeName(element.type, ctx, element);
  }
  if (element.complexType) {
    // Inline complex type - generate anonymous interface
    return 'unknown'; // NOTE: could generate inline type for complex types
  }
  if (element.simpleType) {
    return resolveInlineSimpleType(element.simpleType, ctx);
  }
  return 'string';
}

function isMultiOccurrenceString(maxOccurs: string): boolean {
  const normalized = maxOccurs.trim();
  let firstSignificant = 0;
  while (
    firstSignificant < normalized.length &&
    normalized.charCodeAt(firstSignificant) === 48
  ) {
    firstSignificant += 1;
  }
  if (firstSignificant === normalized.length) return false;

  for (let index = firstSignificant; index < normalized.length; index += 1) {
    const digit = normalized.charCodeAt(index);
    if (digit < 48 || digit > 57) return false;
  }
  const significantLength = normalized.length - firstSignificant;
  if (significantLength > 1) return true;
  return normalized.charCodeAt(firstSignificant) > 49;
}

function hasMultipleOccurrences(element: LocalElement): boolean {
  const maxOccurs = element.maxOccurs;
  if (maxOccurs === 'unbounded') return true;
  if (typeof maxOccurs === 'number') return maxOccurs > 1;
  if (typeof maxOccurs !== 'string') return false;
  return isMultiOccurrenceString(maxOccurs);
}

function addReferencedElementProperty(
  element: LocalElement,
  properties: Array<{ name: string; type: string; hasQuestionToken: boolean }>,
  ctx: GeneratorContext,
  forceOptional: boolean,
): void {
  if (!element.ref) return;
  const declarationContext =
    ctx.declarationProvenance.get(element) ?? ctx.rootContext;
  const refElement = resolveElementReference(
    element.ref,
    declarationContext.lexicalSchema,
    declarationContext.lookupSchema,
    declarationContext.unprefixedNamespaceOverride,
  );
  const occurrenceElement = {
    ...refElement,
    minOccurs: element.minOccurs,
    maxOccurs: element.maxOccurs,
  };
  copyDeclarationProvenance(
    ctx.declarationProvenance,
    occurrenceElement,
    refElement,
  );
  addElementProperty(occurrenceElement, properties, ctx, forceOptional);
}

function addElementProperty(
  element: LocalElement,
  properties: Array<{ name: string; type: string; hasQuestionToken: boolean }>,
  ctx: GeneratorContext,
  forceOptional: boolean,
): void {
  if (element.ref) {
    addReferencedElementProperty(element, properties, ctx, forceOptional);
    return;
  }

  if (!element.name) return;

  const baseType = resolveElementType(element, ctx);
  const tsType = hasMultipleOccurrences(element) ? `${baseType}[]` : baseType;
  const isOptional =
    forceOptional || element.minOccurs === '0' || element.minOccurs === 0;

  properties.push({
    name: element.name,
    type: tsType,
    hasQuestionToken: isOptional,
  });
}

function attributePropertyName(attr: LocalAttribute): string | undefined {
  return attr.ref ? stripNsPrefix(attr.ref) : attr.name;
}

function attributeTsType(attr: LocalAttribute, ctx: GeneratorContext): string {
  if (attr.ref || !attr.type) return 'string';
  return resolveTypeName(attr.type, ctx, attr);
}

function collectAttributes(
  attributes: readonly LocalAttribute[] | undefined,
  properties: PropertyList,
  ctx: GeneratorContext,
): void {
  if (!attributes) return;

  for (const attr of attributes) {
    const name = attributePropertyName(attr);
    if (!name) continue;
    if (attr.use === 'prohibited') {
      removeAttributeProperty(properties, name);
      continue;
    }

    upsertAttributeProperty(properties, {
      name,
      type: attributeTsType(attr, ctx),
      hasQuestionToken: attr.use !== 'required',
    });
  }
}

// =============================================================================
// Internal: Simple Type Generation
// =============================================================================

function generateSimpleType(
  name: string,
  st: TopLevelSimpleType,
  ctx: GeneratorContext,
): void {
  const typeName = simpleTypeTsName(name, ctx);
  if (ctx.generatedTypes.has(typeName)) return;
  ctx.generatedTypes.add(typeName);

  let tsType = 'string';

  if (st.restriction?.base) {
    tsType = resolveTypeName(st.restriction.base, ctx, st.restriction ?? st);
  }
  tsType = enumerationTypeUnion(st) ?? tsType;

  ctx.sourceFile.addTypeAlias({
    name: typeName,
    isExported: true,
    type: tsType,
    docs: ctx.addJsDoc
      ? [{ description: `Generated from simpleType: ${name}` }]
      : undefined,
  });
}

// =============================================================================
// Internal: Root Type Generation
// =============================================================================

function generateRootType(rootTypeName: string, ctx: GeneratorContext): void {
  const elements = ctx.schema.element ?? [];

  // Filter to non-abstract elements that have a name
  const concreteElements = elements.filter((el) => el.name && !el.abstract);

  if (concreteElements.length === 0) return;

  // Build type for each element
  const elementTypes: string[] = [];
  const elementNames: string[] = [];

  for (const el of concreteElements) {
    let elementType: string;
    if (el.type) {
      elementType = resolveTypeName(el.type, ctx, el);
    } else if (el.complexType) {
      // For inline complexType, use the generated interface name
      const interfaceName = inlineTypeTsName(el.name!, ctx);
      elementType = ctx.generatedTypes.has(interfaceName)
        ? interfaceName
        : 'unknown';
    } else {
      elementType = resolveElementType(el, ctx);
    }
    elementTypes.push(elementType);
    elementNames.push(el.name!);
  }

  // For single root: wrap with element name { elementName: Type }
  // For multi-root: union of wrapped types { el1: Type1 } | { el2: Type2 }
  // Root type matches what parse() returns - wrapped with element name for type discrimination
  const wrappedTypes = elementNames.map(
    (name, i) => `{ ${propertyName(name)}: ${elementTypes[i]} }`,
  );
  const rootType =
    wrappedTypes.length === 1 ? wrappedTypes[0] : wrappedTypes.join(' | ');

  const description =
    elementNames.length === 1
      ? `Root schema type (${elementNames[0]} element)`
      : `Root schema type (${elementNames.join(' | ')} elements)`;

  ctx.sourceFile.addTypeAlias({
    name: rootTypeName,
    isExported: true,
    type: rootType,
    docs: ctx.addJsDoc ? [{ description }] : undefined,
  });
}
