/**
 * Scoped xs:boolean lexical validation before ts-xsd coercion.
 */

import {
  localXmlName,
  namespacePreservingRootElement,
  rootElement,
} from './xml-root';

const XML_BOOLEAN_VALUES = new Set(['true', 'false', '1', '0']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface BooleanValidationTarget {
  xml: string;
  objectLabel: string;
}

function collapseXmlSchemaWhitespace(value: string): string {
  return value.replace(/[\t\n\r ]+/g, ' ').replace(/^ | $/g, '');
}

function normalizedBooleanLexeme(value: unknown): string {
  return collapseXmlSchemaWhitespace(String(value));
}

function requireValidLexeme(
  value: unknown,
  target: BooleanValidationTarget,
  description: string,
): void {
  if (!XML_BOOLEAN_VALUES.has(normalizedBooleanLexeme(value))) {
    throw new Error(
      `${target.objectLabel} response contains invalid xs:boolean ${description}`,
    );
  }
}

export function assertValidRootBooleanAttributes(
  target: BooleanValidationTarget,
  attributes: readonly string[],
): void {
  const root = rootElement(target.xml);
  if (!root) return;

  for (const attribute of attributes) {
    const value = root[`@_${attribute}`];
    if (value === undefined) continue;
    requireValidLexeme(value, target, `attribute ${attribute}`);
  }
}

function childValues(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

interface BooleanPathValues {
  values: unknown[];
  repeated: boolean;
}

function valuesAtPath(
  root: Record<string, unknown>,
  path: readonly string[],
): BooleanPathValues {
  let values: unknown[] = [root];
  let repeated = false;
  for (const segment of path) {
    const nextValues: unknown[] = [];
    for (const value of values) {
      if (!isRecord(value)) continue;
      const child = value[segment];
      if (Array.isArray(child) && child.length > 1) repeated = true;
      nextValues.push(...childValues(child));
    }
    values = nextValues;
  }
  return { values, repeated };
}

function elementText(value: unknown): unknown {
  if (isRecord(value) && '#text' in value) return value['#text'];
  return value;
}

/**
 * Validate exact element paths declared as xs:boolean by a canonical schema.
 * The caller supplies the narrow schema-owned paths; this is intentionally not
 * a generic all-boolean-name XML scanner.
 */
export function assertValidBooleanElementPaths(
  target: BooleanValidationTarget,
  paths: readonly (readonly string[])[],
): void {
  const root = rootElement(target.xml);
  if (!root) return;

  for (const path of paths) {
    const pathValues = valuesAtPath(root, path);
    if (pathValues.repeated) {
      throw new Error(
        `${target.objectLabel} response contains repeated xs:boolean element ${path.join('/')}`,
      );
    }
    for (const value of pathValues.values) {
      requireValidLexeme(
        elementText(value),
        target,
        `element ${path.join('/')}`,
      );
    }
  }
}

function localChildValues(value: unknown, segment: string): unknown[] {
  if (!isRecord(value)) return [];
  const result: unknown[] = [];
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('@_') || key === '#text') continue;
    if (localXmlName(key) === segment) result.push(...childValues(child));
  }
  return result;
}

function valuesAtLocalPath(
  root: Record<string, unknown>,
  path: readonly string[],
): unknown[] {
  let values: unknown[] = [root];
  for (const segment of path) {
    values = values.flatMap((value) => localChildValues(value, segment));
  }
  return values;
}

function localAttributeValues(
  value: Record<string, unknown>,
  attribute: string,
): unknown[] {
  return Object.entries(value)
    .filter(
      ([key]) =>
        key.startsWith('@_') && localXmlName(key.slice(2)) === attribute,
    )
    .map(([, attributeValue]) => attributeValue);
}

export interface BooleanAttributePath {
  readonly path: readonly string[];
  readonly attribute: string;
}

function attributeDescription(attributePath: BooleanAttributePath): string {
  return `attribute ${attributePath.path.join('/')}/@${attributePath.attribute}`;
}

function assertConsistentBooleanAttributes(
  target: BooleanValidationTarget,
  attributeValues: unknown[],
  description: string,
): void {
  const normalizedValues = new Set<string>();
  for (const attributeValue of attributeValues) {
    requireValidLexeme(attributeValue, target, description);
    normalizedValues.add(normalizedBooleanLexeme(attributeValue));
  }
  if (normalizedValues.size > 1) {
    throw new Error(
      `${target.objectLabel} response contains conflicting xs:boolean ${description}`,
    );
  }
}

function assertBooleanAttributesAtPath(
  target: BooleanValidationTarget,
  root: Record<string, unknown>,
  attributePath: BooleanAttributePath,
): void {
  const description = attributeDescription(attributePath);
  for (const value of valuesAtLocalPath(root, attributePath.path)) {
    if (!isRecord(value)) continue;
    assertConsistentBooleanAttributes(
      target,
      localAttributeValues(value, attributePath.attribute),
      description,
    );
  }
}

/**
 * Validate attributes at exact schema-owned element paths. Repetition is not
 * rejected here: callers may target children of schema-unbounded elements,
 * while missing elements or attributes remain optional unless schema parsing
 * rejects them.
 */
export function assertValidBooleanAttributePaths(
  target: BooleanValidationTarget,
  attributePaths: readonly BooleanAttributePath[],
): void {
  const root = namespacePreservingRootElement(target.xml)?.value;
  if (!root) return;

  for (const attributePath of attributePaths) {
    assertBooleanAttributesAtPath(target, root, attributePath);
  }
}
