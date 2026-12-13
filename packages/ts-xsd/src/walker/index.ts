/**
 * Schema Walker - Generator-based traversal for W3C Schema objects
 *
 * Provides a single source of truth for schema traversal logic.
 * All consumers (xml/parse, xml/build, interface-generator) use these
 * generators instead of reimplementing traversal.
 *
 * @example
 * ```typescript
 * // Find a complexType by name (stops at first match)
 * for (const { ct, schema } of walkComplexTypes(rootSchema)) {
 *   if (ct.name === 'PersonType') return { type: ct, schema };
 * }
 *
 * // Iterate all elements in a complexType (handles inheritance)
 * for (const { element, optional, array } of walkElements(complexType, schema)) {
 *   console.log(element.name, optional ? '?' : '', array ? '[]' : '');
 * }
 * ```
 */

// Using schema-like types because walker needs to work with both:
// 1. Parsed schemas at runtime (Schema from xsd/types.ts)
// 2. `as const` literals for type inference (readonly arrays)
// The "Like" types are loose enough to accept both.
import type {
  SchemaLike,
  ComplexTypeLike,
  ElementLike,
  AttributeLike,
  GroupLike,
  SimpleTypeLike,
} from '../xsd/schema-like';
import { XSD_SCALAR_TYPE_NAMES } from '../xsd/simple-content';

// =============================================================================
// Types
// =============================================================================

/** Result of walking complexTypes */
export type ComplexTypeEntry = {
  readonly ct: ComplexTypeLike;
  readonly schema: SchemaLike;
};

/** Result of walking simpleTypes */
export type SimpleTypeEntry = {
  readonly st: SimpleTypeLike;
  readonly schema: SchemaLike;
};

/** Result of walking elements */
export type ElementEntry = {
  readonly element: ElementLike;
  /** Element is optional (minOccurs=0 or inside choice) */
  readonly optional: boolean;
  /** Element is array (maxOccurs > 1 or unbounded) */
  readonly array: boolean;
  /** Source group type */
  readonly source: 'sequence' | 'choice' | 'all' | 'extension';
  /** Schema where the element is defined (for namespace prefix resolution) */
  readonly schema: SchemaLike;
};

/** Result of walking attributes */
export type AttributeEntry = {
  readonly attribute: AttributeLike;
  /** Attribute is required (use="required") */
  readonly required: boolean;
  /** Schema where the attribute is defined (for namespace prefix resolution) */
  readonly schema: SchemaLike;
};

/** Result of walking top-level elements */
export type TopLevelElementEntry = {
  readonly element: ElementLike;
  readonly schema: SchemaLike;
};

/** Options for schema-level walkers */
export type WalkOptions = {
  /** Only recurse into $includes, not $imports (default: false) */
  readonly includesOnly?: boolean;
};

type InternalWalkOptions = WalkOptions & {
  readonly seenSchemas: Set<SchemaLike>;
};

function internalWalkOptions(options: WalkOptions): InternalWalkOptions {
  return { ...options, seenSchemas: new Set<SchemaLike>() };
}

function enterSchemaOnce(
  schema: SchemaLike,
  options: InternalWalkOptions,
): boolean {
  if (options.seenSchemas.has(schema)) return false;
  options.seenSchemas.add(schema);
  return true;
}

// =============================================================================
// Schema-level Walkers (traverse $imports and $includes)
// =============================================================================

function* walkSchemaEntries<T>(
  schema: SchemaLike,
  options: InternalWalkOptions,
  walkOwn: (schema: SchemaLike) => Generator<T>,
): Generator<T> {
  if (!enterSchemaOnce(schema, options)) return;
  yield* walkOwn(schema);
  yield* walkNestedSchemas(schema, options, (nested, nestedOptions) =>
    walkSchemaEntries(nested, nestedOptions, walkOwn),
  );
}

/**
 * Walk all complexTypes in a schema and its $imports/$includes (depth-first).
 *
 * @param schema - Root schema to start from
 * @param options - Walk options (e.g., includesOnly to skip $imports)
 * @yields ComplexType with the schema it was found in
 *
 * @example
 * ```typescript
 * function findComplexType(name: string, schema: SchemaLike) {
 *   for (const { ct, schema: s } of walkComplexTypes(schema)) {
 *     if (ct.name === name) return { type: ct, schema: s };
 *   }
 * }
 * ```
 */
export function* walkComplexTypes(
  schema: SchemaLike,
  options: WalkOptions = {},
): Generator<ComplexTypeEntry> {
  yield* walkComplexTypesInternal(schema, internalWalkOptions(options));
}

function* walkComplexTypesInternal(
  schema: SchemaLike,
  options: InternalWalkOptions,
): Generator<ComplexTypeEntry> {
  yield* walkSchemaEntries(schema, options, declaredComplexTypes);
}

function* declaredComplexTypes(
  schema: SchemaLike,
): Generator<ComplexTypeEntry> {
  yield* ownComplexTypes(schema);
  yield* redefineComplexTypes(schema);
  yield* overrideComplexTypes(schema);
}

/** Yield complexTypes declared directly in the schema. */
function* ownComplexTypes(schema: SchemaLike): Generator<ComplexTypeEntry> {
  const complexTypes = schema.complexType;
  if (!complexTypes) return;

  if (Array.isArray(complexTypes)) {
    for (const ct of complexTypes) {
      yield { ct, schema };
    }
  } else {
    // Object format: { TypeName: { ... } }
    for (const [name, ct] of Object.entries(complexTypes)) {
      yield { ct: { ...ct, name } as ComplexTypeLike, schema };
    }
  }
}

/** Yield complexTypes from redefine blocks. */
function* redefineComplexTypes(
  schema: SchemaLike,
): Generator<ComplexTypeEntry> {
  for (const redef of schema.redefine ?? []) {
    for (const ct of redef.complexType ?? []) {
      yield { ct, schema };
    }
  }
}

/** Yield complexTypes from override blocks (XSD 1.1). */
function* overrideComplexTypes(
  schema: SchemaLike,
): Generator<ComplexTypeEntry> {
  for (const ovr of schema.override ?? []) {
    for (const ct of ovr.complexType ?? []) {
      yield { ct, schema };
    }
  }
}

/**
 * Recurse into $includes (same namespace), then $imports (different namespace).
 */
function* walkNestedSchemas<T>(
  schema: SchemaLike,
  options: InternalWalkOptions,
  walker: (schema: SchemaLike, options: InternalWalkOptions) => Generator<T>,
): Generator<T> {
  // Recurse into $includes (same namespace - content is merged)
  if (schema.$includes) {
    for (const included of schema.$includes) {
      yield* walker(included, options);
    }
  }

  // Recurse into $imports (different namespace) - skip if includesOnly
  if (!options.includesOnly && schema.$imports) {
    for (const imported of schema.$imports) {
      yield* walker(imported, options);
    }
  }
}

/**
 * Walk all simpleTypes in a schema and its $imports/$includes.
 */
export function* walkSimpleTypes(
  schema: SchemaLike,
  options: WalkOptions = {},
): Generator<SimpleTypeEntry> {
  yield* walkSimpleTypesInternal(schema, internalWalkOptions(options));
}

function* walkSimpleTypesInternal(
  schema: SchemaLike,
  options: InternalWalkOptions,
): Generator<SimpleTypeEntry> {
  yield* walkSchemaEntries(schema, options, declaredSimpleTypes);
}

function* declaredSimpleTypes(schema: SchemaLike): Generator<SimpleTypeEntry> {
  yield* ownSimpleTypes(schema);
  yield* redefineSimpleTypes(schema);
  yield* overrideSimpleTypes(schema);
}

/** Yield simpleTypes declared directly in the schema. */
function* ownSimpleTypes(schema: SchemaLike): Generator<SimpleTypeEntry> {
  const simpleTypes = schema.simpleType;
  if (!simpleTypes) return;

  if (Array.isArray(simpleTypes)) {
    for (const st of simpleTypes) {
      yield { st, schema };
    }
  } else {
    for (const [name, st] of Object.entries(simpleTypes)) {
      yield { st: { ...st, name } as SimpleTypeLike, schema };
    }
  }
}

/** Yield simpleTypes from redefine blocks. */
function* redefineSimpleTypes(schema: SchemaLike): Generator<SimpleTypeEntry> {
  for (const redef of schema.redefine ?? []) {
    for (const st of redef.simpleType ?? []) {
      yield { st, schema };
    }
  }
}

/** Yield simpleTypes from override blocks (XSD 1.1). */
function* overrideSimpleTypes(schema: SchemaLike): Generator<SimpleTypeEntry> {
  for (const ovr of schema.override ?? []) {
    for (const st of ovr.simpleType ?? []) {
      yield { st, schema };
    }
  }
}

/**
 * Walk all top-level elements in a schema and its $imports/$includes.
 */
export function* walkTopLevelElements(
  schema: SchemaLike,
  options: WalkOptions = {},
): Generator<TopLevelElementEntry> {
  yield* walkTopLevelElementsInternal(schema, internalWalkOptions(options));
}

function* walkTopLevelElementsInternal(
  schema: SchemaLike,
  options: InternalWalkOptions,
): Generator<TopLevelElementEntry> {
  yield* walkSchemaEntries(schema, options, ownTopLevelElements);
}

function* ownTopLevelElements(
  schema: SchemaLike,
): Generator<TopLevelElementEntry> {
  for (const element of schema.element ?? []) {
    yield { element, schema };
  }
}

// =============================================================================
// Lookup Helpers (use walkers internally)
// =============================================================================

/**
 * Find a complexType by name, searching schema and $imports.
 * Returns both the type AND the schema it was found in (important for inheritance).
 */
export function findComplexType(
  name: string,
  schema: SchemaLike,
): ComplexTypeEntry | undefined {
  for (const entry of walkComplexTypes(schema)) {
    if (entry.ct.name === name) {
      return entry;
    }
  }
  return undefined;
}

/**
 * Find a simpleType by name, searching schema and $imports.
 */
export function findSimpleType(
  name: string,
  schema: SchemaLike,
): SimpleTypeEntry | undefined {
  for (const entry of walkSimpleTypes(schema)) {
    if (entry.st.name === name) {
      return entry;
    }
  }
  return undefined;
}

/**
 * Find a top-level element by name, searching schema and $imports.
 */
export function findElement(
  name: string,
  schema: SchemaLike,
): TopLevelElementEntry | undefined {
  for (const entry of walkTopLevelElements(schema)) {
    if (entry.element.name === name) {
      return entry;
    }
  }
  return undefined;
}

// =============================================================================
// ComplexType Content Walkers
// =============================================================================

/**
 * Walk all elements in a complexType, handling:
 * - sequence, choice, all groups
 * - Nested groups (recursive)
 * - complexContent/extension inheritance
 * - Group references
 *
 * @param ct - ComplexType to walk
 * @param schema - Schema context (for resolving base types and group refs)
 * @yields Elements with metadata (optional, array, source)
 */
export function* walkElements(
  ct: ComplexTypeLike,
  schema: SchemaLike,
): Generator<ElementEntry> {
  // Handle complexContent/extension (inheritance)
  if (ct.complexContent?.extension) {
    const ext = ct.complexContent.extension;

    // First yield inherited elements from base type
    if (ext.base) {
      const baseName = stripNsPrefix(ext.base);
      const baseEntry = findComplexType(baseName, schema);
      if (baseEntry) {
        // Use the schema where base was found for proper context
        yield* walkElements(baseEntry.ct, baseEntry.schema);
      }
    }

    // Then yield extension's own elements (defined in current schema)
    yield* walkGroup(ext.sequence, 'sequence', schema);
    yield* walkGroup(ext.choice, 'choice', schema);
    yield* walkGroup(ext.all, 'all', schema);

    // Handle group reference in extension
    if (ext.group?.ref) {
      yield* walkGroupRef(ext.group.ref, schema);
    }
    return;
  }

  // Handle complexContent/restriction
  if (ct.complexContent?.restriction) {
    const rest = ct.complexContent.restriction;
    yield* walkGroup(rest.sequence, 'sequence', schema);
    yield* walkGroup(rest.choice, 'choice', schema);
    yield* walkGroup(rest.all, 'all', schema);
    if (rest.group?.ref) {
      yield* walkGroupRef(rest.group.ref, schema);
    }
    return;
  }

  // Direct content (no complexContent)
  yield* walkGroup(ct.sequence, 'sequence', schema);
  yield* walkGroup(ct.choice, 'choice', schema);
  yield* walkGroup(ct.all, 'all', schema);

  // Handle group reference
  if (ct.group?.ref) {
    yield* walkGroupRef(ct.group.ref, schema);
  }
}

/**
 * Walk elements in a group (sequence/choice/all), handling nested groups.
 */
function* walkGroup(
  group: GroupLike | undefined,
  source: 'sequence' | 'choice' | 'all',
  schema: SchemaLike,
  parentOptional = false,
  parentArray = false,
): Generator<ElementEntry> {
  if (!group) return;

  // Check group-level minOccurs/maxOccurs
  const groupOptional =
    parentOptional || group.minOccurs === 0 || group.minOccurs === '0';
  const groupArray = parentArray || isArray(group);

  // Elements in choice are always optional (only one is selected)
  const choiceOptional = source === 'choice';

  // Yield direct elements
  for (const element of group.element ?? []) {
    const optional =
      choiceOptional ||
      groupOptional ||
      element.minOccurs === 0 ||
      element.minOccurs === '0';
    const array = groupArray || isArray(element);
    yield* elementEntries(element, optional, array, source, schema);
  }

  // Recurse into nested sequences
  for (const nested of asGroupArray(group.sequence)) {
    yield* walkGroup(nested, 'sequence', schema, groupOptional, groupArray);
  }

  // Recurse into nested choices (elements become optional)
  for (const nested of asGroupArray(group.choice)) {
    yield* walkGroup(
      nested,
      'choice',
      schema,
      true,
      groupArray || isArray(nested),
    );
  }

  // Handle group references within the group
  for (const ref of asGroupArray(group.group)) {
    if (ref.ref) {
      yield* walkGroupRef(
        ref.ref,
        schema,
        groupOptional || choiceOptional,
        groupArray || isArray(ref),
      );
    }
  }
}

/** Normalize a possibly single group value to an array. */
function asGroupArray<T>(value: T | readonly T[] | undefined): readonly T[] {
  if (value == null) return [];
  return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

/**
 * Yield the entries for one direct group element: substitutes of an abstract
 * element ref when present, otherwise the element itself.
 */
function* elementEntries(
  element: ElementLike,
  optional: boolean,
  array: boolean,
  source: 'sequence' | 'choice' | 'all' | 'extension',
  schema: SchemaLike,
): Generator<ElementEntry> {
  // Handle element reference to abstract element with substitution group
  const substitutes = abstractSubstitutes(element, schema);
  if (substitutes) {
    // Abstract element - yield substitutes found in this schema
    for (const sub of substitutes) {
      yield { element: sub, optional, array, source, schema };
    }
    return;
  }

  yield { element, optional, array, source, schema };
}

/**
 * Substitutes for an element ref to an abstract element, or undefined when
 * the element needs no substitution handling. No substitutes in this schema
 * yields undefined so the parser can handle substitution via the root schema.
 */
function abstractSubstitutes(
  element: ElementLike,
  schema: SchemaLike,
): ElementLike[] | undefined {
  if (!element.ref) return undefined;

  const refName = stripNsPrefix(element.ref);
  const refEntry = findElement(refName, schema);
  if (!refEntry || !isAbstractElement(refEntry.element)) return undefined;

  const substitutes = findSubstitutes(refName, schema);
  return substitutes.length > 0 ? substitutes : undefined;
}

/**
 * Walk elements from a group reference (xs:group ref="...").
 */
function* walkGroupRef(
  ref: string,
  schema: SchemaLike,
  parentOptional = false,
  parentArray = false,
): Generator<ElementEntry> {
  const groupName = stripNsPrefix(ref);
  const group = findGroup(groupName, schema);

  if (group) {
    // Group can have sequence/choice/all
    if (group.sequence) {
      yield* walkGroup(
        group.sequence,
        'sequence',
        schema,
        parentOptional,
        parentArray,
      );
    }
    if (group.choice) {
      yield* walkGroup(group.choice, 'choice', schema, true, parentArray);
    }
    if (group.all) {
      yield* walkGroup(group.all, 'all', schema, parentOptional, parentArray);
    }
  }
}

/**
 * Walk all attributes in a complexType, handling:
 * - Direct attributes
 * - complexContent/extension attributes
 * - simpleContent/extension attributes
 * - Inherited attributes from base type
 * - AttributeGroup references
 */
export function* walkAttributes(
  ct: ComplexTypeLike,
  schema: SchemaLike,
): Generator<AttributeEntry> {
  // Handle complexContent/extension
  if (ct.complexContent?.extension) {
    const ext = ct.complexContent.extension;

    // Inherited attributes from base
    yield* walkBaseAttributes(ext.base, schema);

    // Extension's own attributes (resolve refs)
    yield* resolvedAttributes(ext.attribute, schema);

    // AttributeGroup references
    yield* walkAttributeGroupRefs(ext.attributeGroup, schema);
    return;
  }

  // Handle simpleContent/extension
  if (ct.simpleContent?.extension) {
    const ext = ct.simpleContent.extension;

    // Inherited attributes from a complex simple-content base
    yield* walkBaseAttributes(ext.base, schema);

    // Extension's own attributes (resolve refs)
    yield* resolvedAttributes(ext.attribute, schema);

    yield* walkAttributeGroupRefs(ext.attributeGroup, schema);
    return;
  }

  // Handle simpleContent/restriction
  if (ct.simpleContent?.restriction) {
    const restriction = ct.simpleContent.restriction;

    yield* walkBaseAttributes(restriction.base, schema);
    yield* resolvedAttributes(restriction.attribute, schema);
    yield* walkAttributeGroupRefs(restriction.attributeGroup, schema);
    return;
  }

  // Direct attributes (resolve refs)
  yield* resolvedAttributes(ct.attribute, schema);

  // AttributeGroup references
  yield* walkAttributeGroupRefs(ct.attributeGroup, schema);
}

/** Yield attributes inherited from the base type of an extension. */
function* walkBaseAttributes(
  base: string | undefined,
  schema: SchemaLike,
): Generator<AttributeEntry> {
  if (!base) return;

  const baseName = stripNsPrefix(base);
  if (XSD_SCALAR_TYPE_NAMES.has(baseName)) return;

  const baseEntry = findComplexType(baseName, schema);
  if (baseEntry) {
    yield* walkAttributes(baseEntry.ct, baseEntry.schema);
  }
}

/** Yield declared attributes with attribute refs resolved. */
function* resolvedAttributes(
  attributes: readonly AttributeLike[] | undefined,
  schema: SchemaLike,
): Generator<AttributeEntry> {
  for (const attr of attributes ?? []) {
    const resolved = resolveAttribute(attr, schema);
    if (resolved) {
      yield {
        attribute: resolved,
        required: resolved.use === 'required',
        schema,
      };
    }
  }
}

/**
 * Walk attributes from attributeGroup references.
 */
function* walkAttributeGroupRefs(
  refs: readonly unknown[] | undefined,
  schema: SchemaLike,
): Generator<AttributeEntry> {
  if (!refs) return;

  for (const ref of refs) {
    const refObj = ref as { ref?: string };
    if (refObj.ref) {
      const groupName = stripNsPrefix(refObj.ref);
      const group = findAttributeGroup(groupName, schema);
      if (group?.attribute) {
        for (const attribute of group.attribute as AttributeLike[]) {
          yield { attribute, required: attribute.use === 'required', schema };
        }
      }
    }
  }
}

// =============================================================================
// Group/AttributeGroup Finders
// =============================================================================

/**
 * Search a name in the current schema's declarations, then in $includes
 * (same namespace) and $imports (different namespace), depth-first.
 */
function findInSchemas<T>(
  name: string,
  schema: SchemaLike,
  searchOwn: (name: string, schema: SchemaLike) => T | undefined,
): T | undefined {
  // Search in current schema
  const found = searchOwn(name, schema);
  if (found) return found;

  // Search in $includes (same namespace), then $imports (different namespace)
  const linkedSchemas: SchemaLike[] = [];
  if (schema.$includes) linkedSchemas.push(...schema.$includes);
  if (schema.$imports) linkedSchemas.push(...schema.$imports);
  for (const linked of linkedSchemas) {
    const result = findInSchemas(name, linked, searchOwn);
    if (result) return result;
  }

  return undefined;
}

/**
 * Find a named group (xs:group) by name.
 */
function findGroup(
  name: string,
  schema: SchemaLike,
): { sequence?: GroupLike; choice?: GroupLike; all?: GroupLike } | undefined {
  return findInSchemas(name, schema, findGroupInSchema);
}

/** Search a named group in a single schema's declarations. */
function findGroupInSchema(
  name: string,
  schema: SchemaLike,
): { sequence?: GroupLike; choice?: GroupLike; all?: GroupLike } | undefined {
  for (const g of (schema.group ?? []) as Array<{
    name?: string;
    sequence?: GroupLike;
    choice?: GroupLike;
    all?: GroupLike;
  }>) {
    if (g.name === name) return g;
  }
  return undefined;
}

/**
 * Find a top-level attribute by name.
 * Searches current schema and $imports.
 */
function findAttribute(
  name: string,
  schema: SchemaLike,
): AttributeLike | undefined {
  return findInSchemas(name, schema, findAttributeInSchema);
}

/** Search a top-level attribute in a single schema's declarations. */
function findAttributeInSchema(
  name: string,
  schema: SchemaLike,
): AttributeLike | undefined {
  // Search in current schema's top-level attributes
  const schemaWithAttrs = schema as { attribute?: readonly AttributeLike[] };
  for (const attr of schemaWithAttrs.attribute ?? []) {
    if (attr.name === name) return attr;
  }
  return undefined;
}

/**
 * Resolve an attribute - handles both direct attributes and refs.
 * Returns the resolved attribute with its name.
 */
function resolveAttribute(
  attribute: AttributeLike,
  schema: SchemaLike,
): AttributeLike | undefined {
  // If attribute has a ref, resolve it
  if (attribute.ref) {
    const refName = stripNsPrefix(attribute.ref);
    const resolved = findAttribute(refName, schema);
    if (resolved) {
      // Merge ref's use with resolved attribute
      return {
        ...resolved,
        use: attribute.use ?? resolved.use,
      } as AttributeLike;
    }
    // Fallback: create attribute with ref name
    return {
      name: refName,
      type: 'xs:string',
      use: attribute.use,
    } as AttributeLike;
  }
  // Direct attribute
  return attribute;
}

/**
 * Find an attributeGroup by name.
 */
function findAttributeGroup(
  name: string,
  schema: SchemaLike,
): { attribute?: readonly AttributeLike[] } | undefined {
  return findInSchemas(name, schema, findAttributeGroupInSchema);
}

/** Search an attributeGroup in a single schema's declarations. */
function findAttributeGroupInSchema(
  name: string,
  schema: SchemaLike,
): { attribute?: readonly AttributeLike[] } | undefined {
  for (const g of (schema.attributeGroup ?? []) as Array<{
    name?: string;
    attribute?: readonly AttributeLike[];
  }>) {
    if (g.name === name) return g;
  }
  return undefined;
}

// =============================================================================
// Utilities
// =============================================================================

/**
 * Strip namespace prefix from a QName (e.g., "tns:PersonType" -> "PersonType")
 */
export function stripNsPrefix(name: string): string {
  const colonIndex = name.indexOf(':');
  return colonIndex >= 0 ? name.slice(colonIndex + 1) : name;
}

/**
 * Check if element/group has maxOccurs > 1 (is array)
 */
function isArray(item: { maxOccurs?: number | string }): boolean {
  if (item.maxOccurs === 'unbounded') return true;
  if (typeof item.maxOccurs === 'number') return item.maxOccurs > 1;
  if (typeof item.maxOccurs === 'string') {
    if (item.maxOccurs === 'unbounded') return true;
    const num = Number.parseInt(item.maxOccurs, 10);
    return !Number.isNaN(num) && num > 1;
  }
  return false;
}

// =============================================================================
// Wildcard (xs:any) Support
// =============================================================================

/**
 * Check whether a complexType permits wildcard child elements (xs:any).
 * Handles sequence/choice/all, nested groups, group references,
 * and complexContent extension/restriction (including base types).
 */
export function hasWildcard(ct: ComplexTypeLike, schema: SchemaLike): boolean {
  const seenTypes = new Set<ComplexTypeLike>();
  const seenGroupRefs = new Set<string>();

  const groupsHaveAny = (...groups: (GroupLike | undefined)[]): boolean =>
    groups.some(groupHasAny);

  function namedGroupHasAny(ref: string | undefined): boolean {
    if (!ref || seenGroupRefs.has(ref)) return false;
    seenGroupRefs.add(ref);
    const named = findGroup(stripNsPrefix(ref), schema);
    if (!named) return false;
    return groupsHaveAny(named.sequence, named.choice, named.all);
  }

  function groupHasAny(group: GroupLike | undefined): boolean {
    if (!group) return false;
    if (group.any && group.any.length > 0) return true;
    if (
      [...(group.sequence ?? []), ...(group.choice ?? [])].some(groupHasAny)
    ) {
      return true;
    }
    return (group.group ?? []).some((ref) => namedGroupHasAny(ref.ref));
  }

  function extHasAny(current: ComplexTypeLike): boolean {
    const ext =
      current.complexContent?.extension ?? current.complexContent?.restriction;
    if (!ext) return false;
    if (groupsHaveAny(ext.sequence, ext.choice, ext.all)) return true;
    if (namedGroupHasAny(ext.group?.ref)) return true;
    if (!ext.base) return false;
    const baseEntry = findComplexType(stripNsPrefix(ext.base), schema);
    return baseEntry ? visit(baseEntry.ct) : false;
  }

  function visit(current: ComplexTypeLike): boolean {
    if (seenTypes.has(current)) return false;
    seenTypes.add(current);
    if (groupsHaveAny(current.sequence, current.choice, current.all)) {
      return true;
    }
    return extHasAny(current) || namedGroupHasAny(current.group?.ref);
  }

  return visit(ct);
}

// =============================================================================
// Substitution Group Support
// =============================================================================

/**
 * Check if an element is abstract
 */
export function isAbstractElement(element: ElementLike): boolean {
  return (
    (element as { abstract?: boolean | string }).abstract === true ||
    (element as { abstract?: boolean | string }).abstract === 'true'
  );
}

/**
 * Find all elements that substitute for a given abstract element.
 * This handles XSD substitution groups where concrete elements can
 * substitute for an abstract element.
 */
export function findSubstitutes(
  abstractElementName: string,
  schema: SchemaLike,
): ElementLike[] {
  const substitutes: ElementLike[] = [];

  // Walk all top-level elements looking for substitutionGroup
  for (const { element } of walkTopLevelElements(schema)) {
    const subGroup = (element as { substitutionGroup?: string })
      .substitutionGroup;
    if (subGroup) {
      const subGroupName = stripNsPrefix(subGroup);
      if (subGroupName === abstractElementName) {
        substitutes.push(element);
      }
    }
  }

  return substitutes;
}
