/**
 * Schema Resolver
 *
 * Resolves a schema with all its imports, includes, extensions, and substitution groups
 * into a single self-contained schema. This makes codegen straightforward - no need to
 * track cross-schema dependencies.
 *
 * Uses the SchemaTraverser for OO traversal with real W3C XSD types.
 *
 * Features:
 * - Merges types from $imports (xs:import)
 * - Expands complexContent/extension - flattens inheritance
 * - Expands substitutionGroup - replaces abstract element refs with concrete elements
 */

import type {
  Schema,
  TopLevelComplexType,
  TopLevelSimpleType,
  TopLevelElement,
  NamedGroup,
  NamedAttributeGroup,
  LocalElement,
  LocalAttribute,
  ExplicitGroup,
  All,
  Any,
} from './types';
import {
  expandedQNameKey,
  isDocumentedNoNamespaceQName,
  parseSchemaQName,
  type ParsedSchemaQName,
} from './qname';
import { SchemaTraverser, stripNsPrefix } from './traverser';

function normalizedNamespace(
  namespace: string | undefined,
): string | undefined {
  return namespace || undefined;
}

/**
 * Assign the effective target namespace for every linked schema document.
 * xs:include is the only edge that inherits a namespace: a no-namespace
 * included schema becomes part of the including namespace (chameleon include).
 * xs:import never inherits the importer's namespace.
 */
function collectEffectiveSchemaNamespaces(
  schema: Schema,
): WeakMap<Schema, string | undefined> {
  const namespaces = new WeakMap<Schema, string | undefined>();
  const visiting = new Set<Schema>();

  function walk(current: Schema, inherited: string | undefined): void {
    if (namespaces.has(current) || visiting.has(current)) return;
    visiting.add(current);
    const effective = normalizedNamespace(current.targetNamespace) ?? inherited;
    namespaces.set(current, effective);
    for (const included of current.$includes ?? []) {
      walk(included, effective);
    }
    for (const imported of current.$imports ?? []) {
      walk(imported, undefined);
    }
    visiting.delete(current);
  }

  walk(schema, normalizedNamespace(schema.targetNamespace));
  return namespaces;
}

/**
 * Object-identity provenance for declarations cloned while resolveSchema
 * expands inheritance or substitution groups. The WeakMap is keyed by the
 * returned schema object, so it does not alter the W3C schema shape or appear
 * in serialized schema literals.
 */
const resolvedDeclarationOrigins = new WeakMap<
  Schema,
  WeakMap<object, object>
>();

/** Preserve clone provenance when a resolved schema object is shallow-copied. */
export function copyResolvedDeclarationOrigins(
  sourceSchema: Schema,
  targetSchema: Schema,
): void {
  const origins = resolvedDeclarationOrigins.get(sourceSchema);
  if (origins) resolvedDeclarationOrigins.set(targetSchema, origins);
}

/** Return the original imported declaration for a clone in a resolved schema. */
export function resolvedDeclarationOrigin(
  resolvedSchema: Schema,
  declaration: object,
): object | undefined {
  const origins = resolvedDeclarationOrigins.get(resolvedSchema);
  let current = declaration;
  const seen = new Set<object>();
  for (;;) {
    if (seen.has(current)) return undefined;
    seen.add(current);
    const origin = origins?.get(current);
    if (!origin) return current === declaration ? undefined : current;
    if (!origins?.has(origin)) return origin;
    current = origin;
  }
}

/** Options for schema resolution */
export interface ResolveOptions {
  /** Resolve xs:import - merge types from imported schemas (default: true) */
  resolveImports?: boolean;
  /** Resolve xs:include - merge content from included schemas (default: true) */
  resolveIncludes?: boolean;
  /** Expand complexContent/extension - flatten inheritance (default: true) */
  expandExtensions?: boolean;
  /** Expand substitutionGroup - replace abstract refs with concrete elements (default: true) */
  expandSubstitutions?: boolean;
  /** Filter to root elements only - exclude abstract and referenced elements (default: false) */
  filterToRootElements?: boolean;
  /** Keep linked schema references and lexical root bindings (default: false) */
  keepImportsRef?: boolean;
}

// =============================================================================
// Schema Collector - Traverser that collects all schema components
// =============================================================================

/**
 * Collects all schema components into Maps for resolution.
 *
 * IMPORTANT: Elements are only collected from schemas with the SAME targetNamespace
 * as the root schema. This follows XSD semantics where xs:import brings in types
 * from a different namespace but doesn't merge elements into the current namespace.
 */
class SchemaCollector extends SchemaTraverser {
  readonly complexTypes = new Map<string, TopLevelComplexType>();
  readonly complexTypesByNamespace = new Map<string, TopLevelComplexType>();
  readonly complexTypeNamespaces = new WeakMap<
    TopLevelComplexType,
    string | undefined
  >();
  readonly complexTypeLexicalSchemas = new WeakMap<
    TopLevelComplexType,
    Schema
  >();
  readonly simpleTypes = new Map<string, TopLevelSimpleType>();
  readonly elements = new Map<string, TopLevelElement>();
  readonly groups = new Map<string, NamedGroup>();
  readonly attributeGroups = new Map<string, NamedAttributeGroup>();
  readonly substitutionGroups = new Map<string, TopLevelElement[]>();
  readonly xmlns = new Map<string, string>();

  constructor(
    private readonly schemaNamespaces: WeakMap<Schema, string | undefined>,
  ) {
    super();
  }

  protected override onEnterSchema(schema: Schema): void {
    if (schema.$xmlns) {
      for (const [prefix, uri] of Object.entries(schema.$xmlns)) {
        if (!this.xmlns.has(prefix)) {
          this.xmlns.set(prefix, uri);
        }
      }
    }
  }

  protected override onComplexType(ct: TopLevelComplexType): void {
    // Types are collected from all schemas (needed for extension resolution).
    // The legacy local-name index remains for incomplete in-memory inputs;
    // namespace-aware extension resolution uses the expanded-QName index.
    if (!this.complexTypes.has(ct.name)) {
      this.complexTypes.set(ct.name, ct);
    }
    const namespaceUri = this.schemaNamespaces.get(this.currentSchema);
    this.complexTypeNamespaces.set(ct, namespaceUri);
    this.complexTypeLexicalSchemas.set(ct, this.currentSchema);
    const key = expandedQNameKey(namespaceUri, ct.name);
    if (!this.complexTypesByNamespace.has(key)) {
      this.complexTypesByNamespace.set(key, ct);
    }
  }

  protected override onSimpleType(st: TopLevelSimpleType): void {
    if (!this.simpleTypes.has(st.name)) {
      this.simpleTypes.set(st.name, st);
    }
  }

  protected override onElement(element: TopLevelElement): void {
    // Collect elements from:
    // 1. Same targetNamespace as root schema
    // 2. Schemas with NO targetNamespace (chameleon schemas - adopt importing namespace)
    // 3. Elements with substitutionGroup (needed for substitution expansion)
    // 4. Abstract elements (targets of substitution groups)
    //
    // This follows XSD semantics where:
    // - xs:include merges schemas with same/no namespace
    // - xs:import references schemas with different namespace (elements stay separate)
    // - Chameleon schemas (no targetNamespace) adopt the importing schema's namespace
    const rootNs = this.rootSchema.targetNamespace;
    const currentNs = this.currentSchema.targetNamespace;
    // Treat empty string as "no namespace" — XSD parser sets "" when targetNamespace is absent
    const sameOrNoNamespace = currentNs === rootNs || !currentNs;
    const hasSubstitutionGroup = !!element.substitutionGroup;
    const isAbstract = !!(element as { abstract?: boolean }).abstract;

    if (
      (sameOrNoNamespace || hasSubstitutionGroup || isAbstract) &&
      !this.elements.has(element.name)
    ) {
      this.elements.set(element.name, element);
    }

    // Track substitution groups (from any namespace - substitutes can be cross-namespace)
    if (element.substitutionGroup) {
      const abstractName = stripNsPrefix(element.substitutionGroup);
      const existing = this.substitutionGroups.get(abstractName) ?? [];
      existing.push(element);
      this.substitutionGroups.set(abstractName, existing);
    }
  }

  protected override onGroup(group: NamedGroup): void {
    if (!this.groups.has(group.name)) {
      this.groups.set(group.name, group);
    }
  }

  protected override onAttributeGroup(group: NamedAttributeGroup): void {
    if (!this.attributeGroups.has(group.name)) {
      this.attributeGroups.set(group.name, group);
    }
  }
}

// =============================================================================
// Main Resolution Function
// =============================================================================

function resolvedSchemaXmlns(
  schema: Schema,
  collector: SchemaCollector,
  keepImportsRef: boolean,
): Schema['$xmlns'] {
  // Namespace bindings are lexical to each schema document. When linked
  // provenance is retained, keep the root document's bindings instead of
  // leaking prefixes from imported or included documents into root QNames.
  if (keepImportsRef) return schema.$xmlns;
  if (collector.xmlns.size > 0) return Object.fromEntries(collector.xmlns);
  return schema.$xmlns;
}

function addCollectedDeclarations(
  resolved: Record<string, unknown>,
  collector: SchemaCollector,
  elements: readonly TopLevelElement[],
  complexTypes: readonly TopLevelComplexType[],
): void {
  if (elements.length > 0) resolved.element = elements;
  if (complexTypes.length > 0) resolved.complexType = complexTypes;
  if (collector.simpleTypes.size > 0) {
    resolved.simpleType = Array.from(collector.simpleTypes.values());
  }
  if (collector.groups.size > 0) {
    resolved.group = Array.from(collector.groups.values());
  }
  if (collector.attributeGroups.size > 0) {
    resolved.attributeGroup = Array.from(collector.attributeGroups.values());
  }
}

function addLinkedSchemaReferences(
  resolved: Record<string, unknown>,
  schema: Schema,
  resolveIncludes: boolean,
): void {
  // Include transitive imports reached through includes as well: included
  // content is merged into the resolved schema, and references inside that
  // content still need their original cross-namespace import closure.
  const transitiveImports = collectTransitiveImports(schema);
  if (transitiveImports.length > 0) resolved.$imports = transitiveImports;

  // Included declarations are already merged into the resolved arrays, but
  // their lexical namespace bindings belong to the original include documents.
  const includedSchemas = resolveIncludes ? schema.$includes : undefined;
  if (!includedSchemas?.length) return;
  resolved.$includes = [...includedSchemas];
}

/**
 * Resolve a schema by merging all imports/includes and expanding all references.
 * Returns a new self-contained schema with no external dependencies.
 */
export function resolveSchema(
  schema: Schema,
  options: ResolveOptions = {},
): Schema {
  const {
    resolveImports = true,
    resolveIncludes = true,
    expandExtensions = true,
    expandSubstitutions = true,
    filterToRootElements = false,
    keepImportsRef = false,
  } = options;

  // Use traverser to collect all types
  const collector = new SchemaCollector(
    collectEffectiveSchemaNamespaces(schema),
  );
  collector.traverse(schema, {
    includeImports: resolveImports,
    includeIncludes: resolveIncludes,
  });

  // Determine which elements to include
  const elements = selectElements(collector, filterToRootElements);

  // A resolved schema can be resolved again (for example by layered generator
  // pipelines). WeakMap keys cannot be enumerated, so reuse the existing
  // provenance map as the mutable accumulation target: existing clone-origin
  // links then carry forward while this pass adds any newly cloned wrappers.
  const declarationOrigins =
    resolvedDeclarationOrigins.get(schema) ?? new WeakMap<object, object>();
  const resolvedComplexTypes = expandCollectedComplexTypes(collector, {
    expandExtensions,
    expandSubstitutions,
    declarationOrigins,
  });

  const resolved: Record<string, unknown> = {
    targetNamespace: schema.targetNamespace,
    elementFormDefault: schema.elementFormDefault,
    $filename: schema.$filename,
    $xmlns: resolvedSchemaXmlns(schema, collector, keepImportsRef),
  };
  addCollectedDeclarations(resolved, collector, elements, resolvedComplexTypes);
  if (keepImportsRef) {
    addLinkedSchemaReferences(resolved, schema, resolveIncludes);
  }

  const resolvedSchema = resolved as Schema;
  resolvedDeclarationOrigins.set(resolvedSchema, declarationOrigins);
  return resolvedSchema;
}

interface ComplexTypeExpansionOptions {
  expandExtensions: boolean;
  expandSubstitutions: boolean;
  declarationOrigins: WeakMap<object, object>;
}

function recordTypeExpansion(
  types: readonly TopLevelComplexType[],
  expand: (type: TopLevelComplexType) => TopLevelComplexType,
  declarationOrigins: WeakMap<object, object>,
): TopLevelComplexType[] {
  return types.map((type) => {
    const expanded = expand(type);
    if (expanded !== type) declarationOrigins.set(expanded, type);
    return expanded;
  });
}

function expandCollectedComplexTypes(
  collector: SchemaCollector,
  options: ComplexTypeExpansionOptions,
): TopLevelComplexType[] {
  let resolved = Array.from(collector.complexTypes.values());
  if (options.expandExtensions) {
    resolved = recordTypeExpansion(
      resolved,
      (type) => expandComplexTypeExtension(type, collector),
      options.declarationOrigins,
    );
  }
  if (options.expandSubstitutions) {
    resolved = recordTypeExpansion(
      resolved,
      (type) =>
        expandSubstitutionGroupsInType(
          type,
          collector.elements,
          collector.substitutionGroups,
          options.declarationOrigins,
        ),
      options.declarationOrigins,
    );
  }
  return resolved;
}

interface TransitiveImportState {
  imports: Schema[];
  emitted: Set<Schema>;
  visited: Set<Schema>;
}

function emitTransitiveImport(
  imported: Schema,
  state: TransitiveImportState,
): void {
  if (state.emitted.has(imported)) return;
  state.emitted.add(imported);
  state.imports.push(imported);
}

function visitTransitiveSchema(
  schema: Schema,
  state: TransitiveImportState,
): void {
  if (state.visited.has(schema)) return;
  state.visited.add(schema);
  visitLinkedSchemas(schema, state);
}

function visitLinkedSchemas(
  current: Schema,
  state: TransitiveImportState,
): void {
  for (const imported of current.$imports ?? []) {
    emitTransitiveImport(imported, state);
    visitTransitiveSchema(imported, state);
  }

  for (const included of current.$includes ?? []) {
    visitTransitiveSchema(included, state);
  }
}

/**
 * Collect the deterministic transitive import closure of a schema.
 * Includes are traversed because their merged content can contain references
 * to namespaces imported by the included schema. Included schemas themselves
 * are not emitted as imports; only xs:import-linked schemas are.
 */
export function collectTransitiveImports(schema: Schema): Schema[] {
  const state: TransitiveImportState = {
    imports: [],
    emitted: new Set<Schema>(),
    visited: new Set<Schema>([schema]),
  };
  visitLinkedSchemas(schema, state);
  return state.imports;
}

/**
 * Determine which elements to include in the resolved schema.
 */
function selectElements(
  collector: SchemaCollector,
  filterToRootElements: boolean,
): TopLevelElement[] {
  if (!filterToRootElements) {
    // Keep ALL elements (including abstract and referenced)
    return Array.from(collector.elements.values());
  }

  // Filter to only root elements (not abstract, not referenced)
  const referencedElements = new Set<string>();
  for (const el of collector.elements.values()) {
    collectElementRefs(el, referencedElements);
  }
  for (const ct of collector.complexTypes.values()) {
    collectElementRefsFromType(ct, referencedElements);
  }
  return Array.from(collector.elements.values()).filter((el) =>
    isRootElement(el, referencedElements),
  );
}

/** An element is a root element when it is not abstract and not referenced. */
function isRootElement(
  el: TopLevelElement,
  referencedElements: Set<string>,
): boolean {
  if ((el as Record<string, unknown>).abstract === true) return false;
  if (referencedElements.has(el.name)) return false;
  return true;
}

// =============================================================================
// Extension Expansion
// =============================================================================

type ExtensionBaseQName = ParsedSchemaQName;

interface BaseTypeLookup {
  type?: TopLevelComplexType;
  expand: boolean;
}

function isXmlSchemaAnyType(qname: ExtensionBaseQName): boolean {
  if (qname.localName !== 'anyType') return false;
  if (qname.namespaceUri === 'http://www.w3.org/2001/XMLSchema') return true;
  if (qname.namespaceKnown) return false;
  return qname.prefix === 'xs' || qname.prefix === 'xsd';
}

function shouldAdjustChameleonBaseQName(
  qname: ExtensionBaseQName,
  lexicalSchema: Schema | undefined,
  ownerNamespace: string | undefined,
): boolean {
  if (qname.prefix) return false;
  if (qname.namespaceUri !== undefined) return false;
  if (normalizedNamespace(lexicalSchema?.targetNamespace) !== undefined) {
    return false;
  }
  return ownerNamespace !== undefined;
}

function adjustChameleonBaseQName(
  qname: ExtensionBaseQName,
  lexicalSchema: Schema | undefined,
  ownerNamespace: string | undefined,
): ExtensionBaseQName {
  if (!shouldAdjustChameleonBaseQName(qname, lexicalSchema, ownerNamespace)) {
    return qname;
  }
  return {
    ...qname,
    namespaceUri: ownerNamespace,
    explicitlyNamespaced: true,
    chameleonAdjusted: true,
  };
}

function hasUnboundPrefixInDocumentedSchema(
  qname: ExtensionBaseQName,
  lexicalSchema: Schema | undefined,
): boolean {
  if (!qname.prefix) return false;
  if (qname.namespaceKnown) return false;
  return lexicalSchema?.$xmlns !== undefined;
}

function exactBaseTypeLookup(
  qname: ExtensionBaseQName,
  collector: SchemaCollector,
): BaseTypeLookup {
  const key = expandedQNameKey(qname.namespaceUri, qname.localName);
  return {
    type: collector.complexTypesByNamespace.get(key),
    expand: collector.complexTypesByNamespace.has(key),
  };
}

function legacyUnqualifiedBaseTypeLookup(
  qname: ExtensionBaseQName,
  ownerNamespace: string | undefined,
  collector: SchemaCollector,
): BaseTypeLookup {
  const sameNamespace = collector.complexTypesByNamespace.get(
    expandedQNameKey(ownerNamespace, qname.localName),
  );
  return {
    type: sameNamespace ?? collector.complexTypes.get(qname.localName),
    expand: true,
  };
}

/**
 * Resolve a complexContent base in the lexical document that declared the
 * derived type, then look it up by expanded QName. Local-name fallback remains
 * only for the package's legacy incomplete in-memory schema objects.
 */
function findExtensionBaseType(
  reference: string,
  owner: TopLevelComplexType,
  collector: SchemaCollector,
): BaseTypeLookup {
  const lexicalSchema = collector.complexTypeLexicalSchemas.get(owner);
  const ownerNamespace = collector.complexTypeNamespaces.get(owner);
  const qname = adjustChameleonBaseQName(
    parseSchemaQName(reference, lexicalSchema),
    lexicalSchema,
    ownerNamespace,
  );

  if (hasUnboundPrefixInDocumentedSchema(qname, lexicalSchema)) {
    return { expand: false };
  }
  if (isXmlSchemaAnyType(qname)) return { expand: true };
  if (qname.prefix && !qname.namespaceKnown) {
    return { type: collector.complexTypes.get(qname.localName), expand: true };
  }
  if (
    qname.explicitlyNamespaced ||
    isDocumentedNoNamespaceQName(qname, lexicalSchema)
  ) {
    return exactBaseTypeLookup(qname, collector);
  }
  return legacyUnqualifiedBaseTypeLookup(qname, ownerNamespace, collector);
}

/**
 * Expand complexContent/extension by merging base type properties.
 * Uses a visited set to prevent infinite recursion on circular inheritance.
 */
function expandComplexTypeExtension(
  ct: TopLevelComplexType,
  collector: SchemaCollector,
  visited: Set<TopLevelComplexType> = new Set(),
): TopLevelComplexType {
  const extension = ct.complexContent?.extension;
  if (!extension?.base) return ct;

  // Prevent circular inheritance
  if (visited.has(ct)) {
    return ct;
  }
  visited.add(ct);

  const baseLookup = findExtensionBaseType(extension.base, ct, collector);
  if (!baseLookup.expand) return ct;

  // Collect elements from base type and extension
  const mergedElements: LocalElement[] = [];
  const mergedAnys: Any[] = [];
  const mergedAttributes: LocalAttribute[] = [];

  // Get base type elements
  const baseType = baseLookup.type;
  if (baseType && !visited.has(baseType)) {
    mergeBaseTypeContent(
      baseType,
      collector,
      visited,
      mergedElements,
      mergedAnys,
      mergedAttributes,
    );
  }

  // Add extension elements
  collectElementsFromGroup(extension.sequence, mergedElements);
  collectElementsFromGroup(extension.choice, mergedElements);
  collectElementsFromGroup(extension.all, mergedElements);
  collectAnysFromGroup(extension.sequence, mergedAnys);
  collectAnysFromGroup(extension.choice, mergedAnys);
  collectAnysFromGroup(extension.all, mergedAnys);

  // Add extension attributes
  if (extension.attribute) {
    mergedAttributes.push(...extension.attribute);
  }

  return buildFlattenedType(ct, mergedElements, mergedAnys, mergedAttributes);
}

/**
 * Recursively expand the base type and merge its content into the accumulators.
 */
function mergeBaseTypeContent(
  baseType: TopLevelComplexType,
  collector: SchemaCollector,
  visited: Set<TopLevelComplexType>,
  mergedElements: LocalElement[],
  mergedAnys: Any[],
  mergedAttributes: LocalAttribute[],
): void {
  // Recursively expand base type first
  const expandedBase = expandComplexTypeExtension(baseType, collector, visited);

  // Collect elements from base
  collectElementsFromType(expandedBase, mergedElements);
  collectAnysFromType(expandedBase, mergedAnys);

  // Collect attributes from base
  if (expandedBase.attribute) {
    mergedAttributes.push(...expandedBase.attribute);
  }
}

/**
 * Build the flattened complex type from the merged content,
 * copying over all other properties of the original type.
 */
function buildFlattenedType(
  ct: TopLevelComplexType,
  mergedElements: LocalElement[],
  mergedAnys: Any[],
  mergedAttributes: LocalAttribute[],
): TopLevelComplexType {
  // Build flattened type
  const flattened: Record<string, unknown> = {
    name: ct.name,
  };

  const all = buildFlattenedAll(mergedElements, mergedAnys);
  if (all) {
    flattened.all = all;
  }

  if (mergedAttributes.length > 0) {
    flattened.attribute = mergedAttributes;
  }

  // Copy other properties (excluding complexContent which we've flattened)
  for (const [key, value] of Object.entries(ct)) {
    if (
      ![
        'name',
        'complexContent',
        'all',
        'sequence',
        'choice',
        'attribute',
      ].includes(key)
    ) {
      flattened[key] = value;
    }
  }

  return flattened as TopLevelComplexType;
}

/**
 * Build the flattened `all` content model, or undefined when there is no content.
 */
function buildFlattenedAll(
  mergedElements: LocalElement[],
  mergedAnys: Any[],
): Record<string, unknown> | undefined {
  const all: Record<string, unknown> = {};
  if (mergedElements.length > 0) {
    all.element = mergedElements;
  }
  if (mergedAnys.length > 0) {
    all.any = mergedAnys;
  }
  return Object.keys(all).length > 0 ? all : undefined;
}

/**
 * Collect elements from a complex type's content model.
 */
function collectElementsFromType(
  ct: TopLevelComplexType,
  elements: LocalElement[],
): void {
  collectElementsFromGroup(ct.sequence, elements);
  collectElementsFromGroup(ct.choice, elements);
  collectElementsFromGroup(ct.all, elements);
}

/**
 * Collect xs:any wildcards from a complex type's content model.
 */
function collectAnysFromType(ct: TopLevelComplexType, anys: Any[]): void {
  collectAnysFromGroup(ct.sequence, anys);
  collectAnysFromGroup(ct.choice, anys);
  collectAnysFromGroup(ct.all, anys);
}

/**
 * Collect elements from a group (sequence/choice/all).
 */
function collectElementsFromGroup(
  group: ExplicitGroup | All | undefined,
  elements: LocalElement[],
): void {
  if (!group?.element) return;
  elements.push(...group.element);
}

/**
 * Collect xs:any wildcards from a group (sequence/choice/all),
 * descending into nested groups.
 */
function collectAnysFromGroup(
  group: ExplicitGroup | All | undefined,
  anys: Any[],
): void {
  if (!group) return;
  if (group.any) {
    anys.push(...group.any);
  }
  for (const nested of (group as ExplicitGroup).sequence ?? []) {
    collectAnysFromGroup(nested, anys);
  }
  for (const nested of (group as ExplicitGroup).choice ?? []) {
    collectAnysFromGroup(nested, anys);
  }
}

// =============================================================================
// Substitution Group Expansion
// =============================================================================

/**
 * Expand substitution group references in a complex type.
 * Replaces abstract element refs with concrete substitute elements.
 */
function expandSubstitutionGroupsInType(
  ct: TopLevelComplexType,
  allElements: Map<string, TopLevelElement>,
  substitutionGroups: Map<string, TopLevelElement[]>,
  declarationOrigins: WeakMap<object, object>,
): TopLevelComplexType {
  let changed = false;
  const result = { ...ct } as Record<string, unknown>;

  // Process sequence
  if (ct.sequence) {
    const expanded = expandSubstitutionGroupsInGroup(
      ct.sequence,
      allElements,
      substitutionGroups,
      declarationOrigins,
    );
    if (expanded !== ct.sequence) {
      result.sequence = expanded;
      changed = true;
    }
  }

  // Process all
  if (ct.all) {
    const expanded = expandSubstitutionGroupsInGroup(
      ct.all,
      allElements,
      substitutionGroups,
      declarationOrigins,
    );
    if (expanded !== ct.all) {
      result.all = expanded;
      changed = true;
    }
  }

  // Process choice
  if (ct.choice) {
    const expanded = expandSubstitutionGroupsInGroup(
      ct.choice,
      allElements,
      substitutionGroups,
      declarationOrigins,
    );
    if (expanded !== ct.choice) {
      result.choice = expanded;
      changed = true;
    }
  }

  return changed ? (result as TopLevelComplexType) : ct;
}

/**
 * Expand substitution groups in a group (sequence/all/choice).
 */
function expandSubstitutionGroupsInGroup(
  group: ExplicitGroup | All,
  allElements: Map<string, TopLevelElement>,
  substitutionGroups: Map<string, TopLevelElement[]>,
  declarationOrigins: WeakMap<object, object>,
): ExplicitGroup | All {
  if (!group.element) return group;

  const expandedElements: LocalElement[] = [];
  let hasChanges = false;

  for (const el of group.element) {
    const substitutes = expandAbstractElementRef(
      el,
      allElements,
      substitutionGroups,
      declarationOrigins,
    );
    if (substitutes) {
      // Add each substitute as a separate optional element
      expandedElements.push(...substitutes);
      hasChanges = true;
    } else {
      // Keep original element
      expandedElements.push(el);
    }
  }

  if (!hasChanges) return group;

  return {
    ...group,
    element: expandedElements,
  };
}

/**
 * Expand a ref to an abstract element into its substitutes,
 * or return undefined when the element needs no expansion.
 */
function expandAbstractElementRef(
  el: LocalElement,
  allElements: Map<string, TopLevelElement>,
  substitutionGroups: Map<string, TopLevelElement[]>,
  declarationOrigins: WeakMap<object, object>,
): LocalElement[] | undefined {
  // Check if this is a ref to an abstract element
  if (!el.ref) return undefined;

  const refName = stripNsPrefix(el.ref);
  const refElement = allElements.get(refName);
  if (!refElement?.abstract) return undefined;

  const substitutes = substitutionGroups.get(refName);
  if (!substitutes?.length) return undefined;

  // Expand to substitutes: each substitute becomes a separate optional element
  return substitutes.map((sub) => {
    const expanded = {
      name: sub.name,
      type: sub.type,
      minOccurs: el.minOccurs ?? 0,
      maxOccurs: el.maxOccurs,
    };
    declarationOrigins.set(expanded, sub);
    return expanded;
  });
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Get all substitutes for an abstract element.
 */
export function getSubstitutes(
  abstractElementName: string,
  schema: Schema,
): TopLevelElement[] {
  const collector = new SchemaCollector(
    collectEffectiveSchemaNamespaces(schema),
  );
  collector.traverse(schema);
  return collector.substitutionGroups.get(abstractElementName) ?? [];
}

/**
 * Collect element refs from an element's nested structure
 */
function collectElementRefs(el: TopLevelElement, refs: Set<string>): void {
  const record = el as Record<string, unknown>;
  if (record.complexType) {
    collectElementRefsFromType(record.complexType as TopLevelComplexType, refs);
  }
}

/**
 * Recursively collect element refs from a complex type
 */
function collectElementRefsFromType(
  ct: TopLevelComplexType,
  refs: Set<string>,
): void {
  const record = ct as Record<string, unknown>;

  // Check sequence/all/choice for element refs
  for (const groupKey of ['sequence', 'all', 'choice']) {
    const group = record[groupKey] as Record<string, unknown> | undefined;
    if (group?.element) {
      collectElementRefsFromElements(
        group.element as Array<Record<string, unknown>>,
        refs,
      );
    }
  }

  // Check complexContent/extension
  const cc = record.complexContent as Record<string, unknown> | undefined;
  if (cc?.extension) {
    collectElementRefsFromType(cc.extension as TopLevelComplexType, refs);
  }
}

/**
 * Recursively collect element refs from a list of elements
 */
function collectElementRefsFromElements(
  elements: Array<Record<string, unknown>>,
  refs: Set<string>,
): void {
  for (const el of elements) {
    if (el.ref) {
      // Strip namespace prefix and add to refs
      const refName = stripNsPrefix(el.ref as string);
      refs.add(refName);
    }
    // Recurse into nested complexType
    if (el.complexType) {
      collectElementRefsFromType(el.complexType as TopLevelComplexType, refs);
    }
  }
}
