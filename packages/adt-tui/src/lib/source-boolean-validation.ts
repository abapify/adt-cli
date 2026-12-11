/**
 * Validate source-object xs:boolean lexical values before schema coercion.
 */

import { XMLParser } from 'fast-xml-parser';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseAttributeValue: false,
  trimValues: true,
});

/**
 * xs:boolean attributes declared on classic and CDS/RAP source-object root
 * types in the canonical SAP ADT schemas. Beyond the shared abapsource pair,
 * classic roots carry object-specific booleans that ts-xsd coerces with the
 * same `value === 'true' || value === '1'` rule, so an invalid lexeme would
 * silently render as `false`:
 * - programs: startUsingVariant, lockedByEditor
 * - includes/function groups: lockedByEditor
 * - classes/interfaces: modeled (abapoo)
 * - classes: final, abstract, sharedMemoryEnabled, constructorGenerated,
 *   hasTests
 * Only root-element attributes are inspected, so these names cannot collide
 * with identically named non-boolean attributes on nested elements.
 */
const SOURCE_BOOLEAN_ATTRIBUTES = [
  'fixPointArithmetic',
  'activeUnicodeCheck',
  'startUsingVariant',
  'lockedByEditor',
  'modeled',
  'final',
  'abstract',
  'sharedMemoryEnabled',
  'constructorGenerated',
  'hasTests',
] as const;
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

export function assertValidSourceBooleanAttributes(
  xml: string,
  objectLabel: string,
): void {
  const root = rootElement(xml);
  if (!root) return;

  for (const attribute of SOURCE_BOOLEAN_ATTRIBUTES) {
    const value = root[`@_${attribute}`];
    if (value === undefined) continue;
    if (!XML_BOOLEAN_VALUES.has(String(value).trim())) {
      throw new Error(
        `${objectLabel} response contains invalid xs:boolean attribute ${attribute}`,
      );
    }
  }
}
