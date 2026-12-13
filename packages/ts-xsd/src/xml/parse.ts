/**
 * XML Parser for W3C Schema
 *
 * Parse XML string to typed JavaScript object using W3C-compliant Schema definition.
 * Uses the walker module for schema traversal.
 */

import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom';
import type {
  InferParsedSchema,
  SchemaLike,
  ComplexTypeLike,
  ElementLike,
  AttributeLike,
} from '../infer';
import {
  findComplexType,
  findElement,
  findSimpleType,
  hasWildcard,
  walkElements,
  walkAttributes,
  stripNsPrefix,
} from '../walker';
import {
  simpleContentBaseChain,
  XSD_SCALAR_TYPE_NAMES,
} from '../xsd/simple-content';
import {
  getAttributeValue,
  getChildElements,
  getAllChildElements,
  getTextContent,
  getLocalName,
} from './dom-utils';
import { assertLegalXmlCharacters } from './chars';

/**
 * Find all elements that substitute for a given abstract element
 * Searches current schema and all $imports
 */
function findSubstitutingElements(
  abstractElementName: string,
  schema: SchemaLike,
): Array<{ element: ElementLike; schema: SchemaLike }> {
  const results: Array<{ element: ElementLike; schema: SchemaLike }> = [];

  // Helper to check elements in a schema
  const checkSchema = (s: SchemaLike) => {
    const elements = s.element;
    if (!elements) return;

    for (const el of elements) {
      if (el.substitutionGroup) {
        const subGroupName = stripNsPrefix(el.substitutionGroup);
        if (subGroupName === abstractElementName) {
          results.push({ element: el, schema: s });
        }
      }
    }
  };

  // Check current schema
  checkSchema(schema);

  // Check all imported schemas
  const imports = (schema as { $imports?: SchemaLike[] }).$imports;
  if (imports) {
    for (const imported of imports) {
      checkSchema(imported);
      // Recursively check nested imports
      const nestedResults = findSubstitutingElements(
        abstractElementName,
        imported,
      );
      results.push(...nestedResults);
    }
  }

  return results;
}

/**
 * Check if an element is abstract
 * Searches current schema and all $imports
 */
function isAbstractElement(elementName: string, schema: SchemaLike): boolean {
  // Check current schema
  const elements = schema.element;
  if (elements) {
    for (const el of elements) {
      if (el.name === elementName && el.abstract === true) {
        return true;
      }
    }
  }

  // Check imported schemas
  const imports = (schema as { $imports?: SchemaLike[] }).$imports;
  if (imports) {
    for (const imported of imports) {
      if (isAbstractElement(elementName, imported)) {
        return true;
      }
    }
  }

  return false;
}

import type { Element } from '@xmldom/xmldom';

type XmlElement = Element;

/**
 * Parse XML string to typed object using schema definition
 */
export function parse<T extends SchemaLike>(
  schema: T,
  xml: string,
): InferParsedSchema<T> {
  assertLegalXmlCharacters(xml);
  const doc = new DOMParser({ onError: onWarningStopParsing }).parseFromString(
    xml,
    'text/xml',
  );
  const root = doc?.documentElement;

  if (!root) {
    throw new Error('Invalid XML: missing root element');
  }

  // Get root element name from XML (strip namespace prefix)
  const rootLocalName = getLocalName(root);

  // Find the element declaration for this root
  const elementEntry = findElementByName(schema, rootLocalName);

  if (!elementEntry) {
    throw new Error(`Schema missing element declaration for: ${rootLocalName}`);
  }

  // Check for inline complexType first
  const inlineComplexType = (
    elementEntry.element as { complexType?: ComplexTypeLike }
  ).complexType;
  if (inlineComplexType) {
    const content = parseElement(
      root,
      inlineComplexType,
      elementEntry.schema,
      schema,
    );
    // Wrap result with root element name for type discrimination
    return { [rootLocalName]: content } as InferParsedSchema<T>;
  }

  // Get the type name (strip namespace prefix if present)
  const typeName = stripNsPrefix(
    elementEntry.element.type || elementEntry.element.name || '',
  );

  // Find the complexType definition (searches current schema and $imports)
  const typeEntry = findComplexType(typeName, schema);

  if (!typeEntry) {
    throw new Error(`Schema missing complexType for: ${typeName}`);
  }

  const content = parseElement(root, typeEntry.ct, typeEntry.schema, schema);
  // Wrap result with root element name for type discrimination
  return { [rootLocalName]: content } as InferParsedSchema<T>;
}

/**
 * Find element declaration by name (case-insensitive fallback)
 */
function findElementByName(
  schema: SchemaLike,
  name: string,
): { element: ElementLike; schema: SchemaLike } | undefined {
  // Try exact match first using walker
  const exact = findElement(name, schema);
  if (exact) return exact;

  // Try case-insensitive match in current schema
  const elements = schema.element;
  if (elements) {
    const lowerName = name.toLowerCase();
    const found = elements.find((el) => el.name?.toLowerCase() === lowerName);
    if (found) return { element: found, schema };
  }

  return undefined;
}

/**
 * Parse a single element using its complexType definition
 * Uses walker to iterate elements and attributes (handles inheritance automatically)
 * @param node - The XML element to parse
 * @param typeDef - The complexType definition for this element
 * @param schema - The schema where typeDef is defined (for type resolution)
 * @param rootSchema - The root schema (for substitution group lookups)
 */
function parseElement(
  node: XmlElement,
  typeDef: ComplexTypeLike,
  schema: SchemaLike,
  rootSchema: SchemaLike,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  // Handle simpleContent (text content with attributes)
  if (typeDef.simpleContent?.extension ?? typeDef.simpleContent?.restriction) {
    return parseSimpleContent(node, typeDef, schema, rootSchema);
  }

  // Parse attributes using walker (handles inheritance)
  parseAttributes(node, typeDef, schema, result);

  // Parse child elements using walker (handles inheritance, groups, refs)
  parseChildElements(node, typeDef, schema, rootSchema, result);

  // Capture wildcard (xs:any) children not covered by declared elements
  if (hasWildcard(typeDef, schema)) {
    parseWildcardChildren(node, result);
  }

  return result;
}

function applyAttributeValue(
  node: XmlElement,
  attribute: AttributeLike,
  result: Record<string, unknown>,
): void {
  if (!attribute.name) return;
  const type = attribute.type || 'string';
  const value = getAttributeValue(node, attribute.name);
  if (value !== null) {
    result[attribute.name] = convertValue(value, type);
    return;
  }
  if (attribute.default !== undefined) {
    result[attribute.name] = convertValue(String(attribute.default), type);
  }
}

function parseAttributeEntry(
  node: XmlElement,
  attribute: AttributeLike,
  result: Record<string, unknown>,
): void {
  if (!attribute.name) return;
  if (attribute.use === 'prohibited') {
    delete result[attribute.name];
    return;
  }
  applyAttributeValue(node, attribute, result);
}

/**
 * Parse declared attributes of an element into the result object.
 */
function parseAttributes(
  node: XmlElement,
  typeDef: ComplexTypeLike,
  schema: SchemaLike,
  result: Record<string, unknown>,
): void {
  for (const { attribute } of walkAttributes(typeDef, schema)) {
    parseAttributeEntry(node, attribute, result);
  }
}

/**
 * Parse declared child elements of an element into the result object.
 */
function parseChildElements(
  node: XmlElement,
  typeDef: ComplexTypeLike,
  schema: SchemaLike,
  rootSchema: SchemaLike,
  result: Record<string, unknown>,
): void {
  for (const { element, array } of walkElements(typeDef, schema)) {
    const resolved = resolveElementInfo(element, schema);
    if (!resolved) continue;

    // Check if this is a reference to an abstract element (substitution group head)
    // Use rootSchema for substitution lookups since substitutes can be in any imported schema
    if (isAbstractElement(resolved.name, rootSchema)) {
      parseSubstitutionChildren(node, resolved.name, rootSchema, result);
      continue;
    }

    // Normal element handling
    parseRegularChildren(node, resolved, array, schema, rootSchema, result);
  }
}

/**
 * Parse non-abstract declared children: arrays and single elements.
 */
function parseRegularChildren(
  node: XmlElement,
  resolved: { name: string; typeName: string | undefined },
  array: boolean,
  schema: SchemaLike,
  rootSchema: SchemaLike,
  result: Record<string, unknown>,
): void {
  const children = getChildElements(node, resolved.name);

  if (array || children.length > 1) {
    // Array element
    const values = children.map((child) =>
      parseChildValue(child, resolved.typeName, schema, rootSchema),
    );
    if (values.length > 0) {
      result[resolved.name] = values;
    }
    return;
  }

  if (children.length === 1) {
    // Single element
    result[resolved.name] = parseChildValue(
      children[0],
      resolved.typeName,
      schema,
      rootSchema,
    );
  }
}

/**
 * Parse children that substitute for an abstract element — substitutes can
 * live in any imported schema, so lookups use the root schema.
 */
function parseSubstitutionChildren(
  node: XmlElement,
  headName: string,
  rootSchema: SchemaLike,
  result: Record<string, unknown>,
): void {
  const substitutes = findSubstitutingElements(headName, rootSchema);
  for (const child of getAllChildElements(node)) {
    const childName = getLocalName(child);
    const substitute = substitutes.find((s) => s.element.name === childName);
    if (substitute?.element.name) {
      const subTypeName = substitute.element.type
        ? stripNsPrefix(substitute.element.type)
        : undefined;
      result[substitute.element.name] = parseChildValue(
        child,
        subTypeName,
        substitute.schema,
        rootSchema,
      );
    }
  }
}

/**
 * Collect wildcard (xs:any) children under their qualified tag names.
 * Repeated sibling names become arrays.
 */
function parseWildcardChildren(
  node: XmlElement,
  result: Record<string, unknown>,
): void {
  const seen = new Set<string>();
  for (const child of getAllChildElements(node)) {
    const name = child.tagName; // qualified name preserves ns prefixes
    if (result[name] !== undefined || seen.has(name)) continue;
    seen.add(name);
    const same = getAllChildElements(node).filter((c) => c.tagName === name);
    result[name] =
      same.length > 1 ? same.map(parseAnyValue) : parseAnyValue(child);
  }
}

/**
 * Parse a wildcard (xs:any) element generically:
 * leaf elements become strings, element children become nested records,
 * repeated names become arrays. Attributes are preserved under `@name`
 * keys (including xmlns:* for namespace round-trips) and text content of
 * attributed elements under `_text`. Qualified tag names keep their
 * namespace prefixes so prefixed children round-trip faithfully.
 */
function parseAnyValue(node: XmlElement): unknown {
  const result: Record<string, unknown> = {};
  for (const attr of node.attributes) {
    result[`@${attr.name}`] = attr.value;
  }

  const children = getAllChildElements(node);
  if (children.length === 0) {
    if (Object.keys(result).length === 0) {
      return getTextContent(node);
    }
    const text = getTextContent(node);
    if (text) result._text = text;
    return result;
  }
  for (const child of children) {
    const name = child.tagName;
    const value = parseAnyValue(child);
    const existing = result[name];
    if (existing === undefined) {
      result[name] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      result[name] = [existing, value];
    }
  }
  return result;
}

function resolveSimpleTypeScalarBase(
  typeName: string,
  schema: SchemaLike,
): string {
  let current = stripNsPrefix(typeName);
  let searchSchema = schema;
  const seen = new Set<string>();

  while (!XSD_SCALAR_TYPE_NAMES.has(current)) {
    if (seen.has(current)) {
      throw new Error(
        `Invalid XML schema: circular simpleType restriction "${current}"`,
      );
    }
    seen.add(current);

    const simpleType = findSimpleType(current, searchSchema);
    const nestedBase = simpleType?.st.restriction?.base;
    if (!simpleType || !nestedBase) return current;

    searchSchema = simpleType.schema;
    current = stripNsPrefix(nestedBase);
  }

  return current;
}

function resolveSimpleContentScalarType(
  base: string,
  schema: SchemaLike,
): string {
  const chain = simpleContentBaseChain(base, schema, {
    isScalarType: (typeName, schemaContext) =>
      XSD_SCALAR_TYPE_NAMES.has(typeName) ||
      findSimpleType(typeName, schemaContext) !== undefined,
    complexType: (typeName, schemaContext) => {
      const resolved = findComplexType(typeName, schemaContext);
      return resolved
        ? { declaration: resolved.ct, context: resolved.schema }
        : undefined;
    },
  });
  return resolveSimpleTypeScalarBase(chain.scalarBase, chain.scalarContext);
}

/**
 * Parse simpleContent (text content with attributes)
 */
function parseSimpleContent(
  node: XmlElement,
  typeDef: ComplexTypeLike,
  schema: SchemaLike,
  _rootSchema: SchemaLike,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const simpleContent = typeDef.simpleContent;
  const derivation = simpleContent?.extension ?? simpleContent?.restriction;
  if (!derivation) {
    return result;
  }

  const textContent = getTextContent(node);
  const baseType = derivation.base
    ? resolveSimpleContentScalarType(derivation.base, schema)
    : 'string';
  result.$value = convertValue(textContent, baseType);
  parseAttributes(node, typeDef, schema, result);

  return result;
}

/**
 * Resolve element info (name and type), handling ref
 */
function resolveElementInfo(
  element: ElementLike,
  schema: SchemaLike,
): { name: string; typeName: string | undefined } | undefined {
  // Direct element with name
  if (element.name) {
    return {
      name: element.name,
      typeName: element.type ? stripNsPrefix(element.type) : undefined,
    };
  }

  // Handle element reference - get type from referenced element declaration
  if (element.ref) {
    const refName = stripNsPrefix(element.ref);
    const refElement = findElement(refName, schema);
    if (refElement) {
      const name = refElement.element.name ?? refName;
      return {
        name,
        typeName: refElement.element.type
          ? stripNsPrefix(refElement.element.type)
          : undefined,
      };
    }
    // Fallback: use ref name, no type
    return { name: refName, typeName: undefined };
  }

  return undefined;
}

/**
 * Parse a child element's value (either complex type or simple value)
 */
function parseChildValue(
  child: XmlElement,
  typeName: string | undefined,
  schema: SchemaLike,
  rootSchema: SchemaLike,
): unknown {
  // Find nested complexType if this field has a complex type
  const nestedType = typeName ? findComplexType(typeName, schema) : undefined;

  if (nestedType) {
    return parseElement(child, nestedType.ct, nestedType.schema, rootSchema);
  }

  return convertValue(getTextContent(child) || '', typeName || 'string');
}

/**
 * Convert string value to typed value based on XSD type
 */
function convertValue(value: string, type: string): unknown {
  const localType = stripNsPrefix(type);

  switch (localType) {
    case 'int':
    case 'integer':
    case 'decimal':
    case 'float':
    case 'double':
    case 'short':
    case 'long':
    case 'byte':
    case 'unsignedInt':
    case 'unsignedShort':
    case 'unsignedLong':
    case 'unsignedByte':
    case 'positiveInteger':
    case 'negativeInteger':
    case 'nonPositiveInteger':
    case 'nonNegativeInteger':
      return Number(value);

    case 'boolean': {
      const collapsed = value.trim();
      return collapsed === 'true' || collapsed === '1';
    }

    case 'date':
    case 'dateTime':
      return value; // Keep as string, let consumer parse if needed

    default:
      return value;
  }
}
