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
});

const XML_BOOLEAN_VALUES = new Set(['true', 'false', '1', '0']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rootElement(xml: string): Record<string, unknown> | undefined {
  const parsed = parser.parse(xml) as unknown;
  if (!isRecord(parsed)) return undefined;
  const rootEntry = Object.entries(parsed).find(([key]) => key !== '?xml');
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

function valuesAtPath(
  root: Record<string, unknown>,
  path: readonly string[],
): unknown[] {
  let values: unknown[] = [root];
  for (const segment of path) {
    values = values.flatMap((value) =>
      isRecord(value) ? childValues(value[segment]) : [],
    );
  }
  return values;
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
    for (const value of valuesAtPath(root, path)) {
      requireValidLexeme(
        elementText(value),
        target,
        `element ${path.join('/')}`,
      );
    }
  }
}
