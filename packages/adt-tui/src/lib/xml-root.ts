/**
 * Namespace-aware XML root helpers shared by typed payload validators.
 */

import { XMLParser } from 'fast-xml-parser';

const parserOptions = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: false,
  ignorePiTags: true,
} as const;

const parser = new XMLParser({
  ...parserOptions,
  removeNSPrefix: true,
});

const namespacePreservingParser = new XMLParser({
  ...parserOptions,
  removeNSPrefix: false,
});

export interface XmlRootElement {
  name: string;
  value: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rootElementEntry(
  xml: string,
  xmlParser: XMLParser,
): XmlRootElement | undefined {
  const parsed = xmlParser.parse(xml) as unknown;
  if (!isRecord(parsed)) return undefined;
  const entries = Object.entries(parsed).filter(
    ([key]) => !key.startsWith('?'),
  );
  if (entries.length !== 1) return undefined;
  const entry = entries[0];
  if (!isRecord(entry[1])) return undefined;
  return { name: entry[0], value: entry[1] };
}

export function rootElement(xml: string): Record<string, unknown> | undefined {
  return rootElementEntry(xml, parser)?.value;
}

export function namespacePreservingRootElement(
  xml: string,
): XmlRootElement | undefined {
  return rootElementEntry(xml, namespacePreservingParser);
}

export function localXmlName(name: string): string {
  return name.split(':').pop() ?? name;
}
