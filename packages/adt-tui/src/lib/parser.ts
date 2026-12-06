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
function pushLinkEntries(linkData: unknown, links: HypermediaLink[]): void {
  const linkArray = Array.isArray(linkData) ? linkData : [linkData];

  for (const link of linkArray) {
    if (link && typeof link === 'object') {
      const linkObj = link as Record<string, unknown>;
      const href = linkObj['@_href'] as string;
      const rel = linkObj['@_rel'] as string;

      if (href && rel) {
        links.push({
          href,
          rel,
          type: linkObj['@_type'] as string | undefined,
          title: linkObj['@_title'] as string | undefined,
        });
      }
    }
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

/**
 * Parse ADT XML response
 */
export function parseResponse(xml: string): ParsedResponse {
  const data = parser.parse(xml) as Record<string, unknown>;
  const links = extractLinks(data);
  const { namespace, rootElement } = detectRootInfo(data);

  return {
    raw: xml,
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
