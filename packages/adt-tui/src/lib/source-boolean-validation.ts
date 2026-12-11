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

const SOURCE_BOOLEAN_ATTRIBUTES = [
  'fixPointArithmetic',
  'activeUnicodeCheck',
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
