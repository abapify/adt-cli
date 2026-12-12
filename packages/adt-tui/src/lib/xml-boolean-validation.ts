/**
 * Scoped xs:boolean lexical validation before ts-xsd coercion.
 */

import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
  ignorePiTags: true,
});

const XML_BOOLEAN_VALUES = new Set(['true', 'false', '1', '0']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rootElement(xml: string): Record<string, unknown> | undefined {
  const parsed = parser.parse(xml) as unknown;
  if (!isRecord(parsed)) return undefined;
  const rootEntry = Object.entries(parsed).find(
    ([key]) => !key.startsWith('?'),
  );
  return rootEntry && isRecord(rootEntry[1]) ? rootEntry[1] : undefined;
}

export interface BooleanValidationTarget {
  xml: string;
  objectLabel: string;
}

function requireValidLexeme(
  value: unknown,
  target: BooleanValidationTarget,
  description: string,
): void {
  if (!XML_BOOLEAN_VALUES.has(String(value).trim())) {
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

export interface BooleanAttributePath {
  readonly path: readonly string[];
  readonly attribute: string;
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
  const root = rootElement(target.xml);
  if (!root) return;

  for (const attributePath of attributePaths) {
    const { values } = valuesAtPath(root, attributePath.path);
    for (const value of values) {
      if (!isRecord(value)) continue;
      const attributeValue = value[`@_${attributePath.attribute}`];
      if (attributeValue === undefined) continue;
      requireValidLexeme(
        attributeValue,
        target,
        `attribute ${attributePath.path.join('/')}/@${attributePath.attribute}`,
      );
    }
  }
}
