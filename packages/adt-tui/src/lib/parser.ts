/**
 * XML Response Parser
 *
 * Parses ADT XML responses and extracts hypermedia links.
 */

import { XMLParser } from 'fast-xml-parser';
import type { ParsedResponse, HypermediaLink } from './types';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: false,
  parseAttributeValue: true,
  trimValues: true,
});

/**
 * Push all `atom:link` entries from a single link element (or array of them)
 * onto `links`.
 */
function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function hypermediaLinkOf(link: unknown): HypermediaLink | undefined {
  if (!link || typeof link !== 'object') return undefined;
  const linkObj = link as Record<string, unknown>;
  const href = nonEmptyString(linkObj['@_href']);
  const rel = nonEmptyString(linkObj['@_rel']);
  if (!href || !rel) return undefined;

  return {
    href,
    rel,
    type: nonEmptyString(linkObj['@_type']),
    title: nonEmptyString(linkObj['@_title']),
  };
}

function pushLinkEntries(linkData: unknown, links: HypermediaLink[]): void {
  const linkArray = Array.isArray(linkData) ? linkData : [linkData];

  for (const link of linkArray) {
    const normalized = hypermediaLinkOf(link);
    if (normalized) links.push(normalized);
  }
}

/**
 * Extract all atom:link elements from parsed XML object
 */
function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const text = (value as Record<string, unknown>)['#text'];
    return typeof text === 'string' ? text : undefined;
  }
  return undefined;
}

function pushCollectionEntries(
  collectionData: unknown,
  links: HypermediaLink[],
): void {
  const collections = Array.isArray(collectionData)
    ? collectionData
    : [collectionData];
  for (const collection of collections) {
    if (!collection || typeof collection !== 'object') continue;
    const record = collection as Record<string, unknown>;
    const href = record['@_href'];
    if (typeof href !== 'string') continue;
    const title =
      textOf(record['atom:title']) ??
      textOf(record.title) ??
      textOf(record['app:title']);
    links.push({ href, rel: href, title });
  }
}

function extractLinks(
  obj: unknown,
  links: HypermediaLink[] = [],
): HypermediaLink[] {
  if (!obj || typeof obj !== 'object') return links;

  if (Array.isArray(obj)) {
    for (const item of obj) {
      extractLinks(item, links);
    }
  } else {
    const record = obj as Record<string, unknown>;

    const linkKey = Object.keys(record).find(
      (k) => k === 'atom:link' || k === 'link' || k.endsWith(':link'),
    );

    if (linkKey) {
      pushLinkEntries(record[linkKey], links);
    }
    const collectionKey = Object.keys(record).find(
      (k) =>
        k === 'app:collection' ||
        k === 'collection' ||
        k.endsWith(':collection'),
    );
    if (collectionKey) {
      pushCollectionEntries(record[collectionKey], links);
    }

    for (const key of Object.keys(record)) {
      if (key !== linkKey && key !== collectionKey) {
        extractLinks(record[key], links);
      }
    }
  }

  return links;
}

/**
 * Detect root element and namespace from parsed XML
 */
function detectRootInfo(data: Record<string, unknown>): {
  namespace?: string;
  rootElement?: string;
} {
  const keys = Object.keys(data).filter((k) => k !== '?xml');
  if (keys.length === 0) return {};

  const rootKey = keys[0];
  const colonIndex = rootKey.indexOf(':');

  if (colonIndex > 0) {
    return {
      namespace: rootKey.substring(0, colonIndex),
      rootElement: rootKey.substring(colonIndex + 1),
    };
  }

  return { rootElement: rootKey };
}

function jsonDataOf(parsed: unknown): Record<string, unknown> {
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : { value: parsed };
}

function parseJsonResponse(raw: string): ParsedResponse | undefined {
  try {
    const data = jsonDataOf(JSON.parse(raw) as unknown);
    return { raw, kind: 'json', data, links: extractLinks(data) };
  } catch {
    return undefined;
  }
}

function textResponse(raw: string): ParsedResponse {
  return { raw, kind: 'text', data: {}, links: [] };
}

function parseNonXmlResponse(raw: string, trimmed: string): ParsedResponse {
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseJsonResponse(raw) ?? textResponse(raw);
  }
  return textResponse(raw);
}

/**
 * Parse an ADT response body. ADT endpoints are heterogeneous: hypermedia and
 * object metadata are usually XML, some modern endpoints return JSON, and
 * source endpoints return plain text. The caller does not currently expose a
 * content-type header, so detection deliberately uses the payload shape.
 */
export function parseResponse(raw: string): ParsedResponse {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith('<')) return parseNonXmlResponse(raw, trimmed);

  const data = parser.parse(raw) as Record<string, unknown>;
  const links = extractLinks(data);
  const { namespace, rootElement } = detectRootInfo(data);

  return {
    raw,
    kind: 'xml',
    data,
    links,
    namespace,
    rootElement,
  };
}

/**
 * Get action name from relation URL
 */
export function getActionName(rel: string): string {
  const lastSlash = rel.lastIndexOf('/');
  return lastSlash >= 0 ? rel.substring(lastSlash + 1) : rel;
}

/**
 * Categorize links by type
 */
export function categorizeLinks(links: HypermediaLink[]): {
  navigation: HypermediaLink[];
  actions: HypermediaLink[];
  self: HypermediaLink[];
} {
  const navigation: HypermediaLink[] = [];
  const actions: HypermediaLink[] = [];
  const self: HypermediaLink[] = [];

  for (const link of links) {
    if (link.rel === 'self') {
      self.push(link);
    } else if (
      link.rel.includes('/relations/') ||
      link.rel.includes('adturi')
    ) {
      actions.push(link);
    } else {
      navigation.push(link);
    }
  }

  return { navigation, actions, self };
}
