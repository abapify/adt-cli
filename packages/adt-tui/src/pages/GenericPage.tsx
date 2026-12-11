/**
 * Generic Page Component
 *
 * Fallback page for endpoints without a typed page. It remains the coverage
 * backbone for every ADT object family: XML/JSON metadata is summarized,
 * plain-text source is rendered read-only, and hypermedia links stay
 * navigable.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import type { PageProps, PageResult, MenuItem } from '../lib/types';
import { getActionName } from '../lib/parser';
import { objectEndpointForUrl } from '../lib/object-endpoints';
import { TextPreview } from './_TextPreview';
import { resolveAdtHref } from '../lib/resolve-href';

interface SummaryItem {
  key: string;
  value: string;
}

function shortDisplayPath(url: string, href: string): string {
  let displayPath = href;
  const cleanUrl = url.split('?')[0];
  const currentBase = cleanUrl.split('/').slice(0, -1).join('/');
  if (href.startsWith(currentBase)) {
    displayPath = '.' + href.slice(currentBase.length);
  } else if (href.startsWith('/sap/bc/adt/')) {
    displayPath = href.replace('/sap/bc/adt/', '/');
  }
  return displayPath.length > 40 ? '...' + displayPath.slice(-37) : displayPath;
}

function buildMenu(url: string, response: PageProps['response']): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];

  const seen = new Set<string>();
  for (const link of response.links) {
    const href = resolveAdtHref(url, link.href);
    if (seen.has(href)) continue;
    seen.add(href);
    menu.push({
      key: href,
      label: link.title || getActionName(link.rel),
      icon: '🔗',
      href,
      info: shortDisplayPath(url, href),
    });
  }
  return menu;
}

function SummaryList({
  summary,
}: Readonly<{ summary: SummaryItem[] }>): React.ReactNode {
  if (summary.length === 0) {
    return <Text dimColor>No summary available</Text>;
  }
  return (
    <>
      {summary.map((item) => (
        <Text key={item.key}>
          <Text color="yellow">{item.key}:</Text> {item.value}
        </Text>
      ))}
    </>
  );
}

/**
 * Generic page - returns PageResult for framework rendering
 */
export function genericPage({ url, response }: PageProps): PageResult {
  const summary = extractSummary(response.data);
  const menu = buildMenu(url, response);
  const endpoint = objectEndpointForUrl(url);
  const objectName = url.split('?')[0].split('/').filter(Boolean).at(-1);
  const textPreviewSurfaceReserveRows = 1 + (endpoint ? 1 : 0);

  const content = (
    <Box flexDirection="column">
      <Text dimColor>URL: {url}</Text>
      {endpoint && (
        <Text>
          <Text color="cyan">{endpoint.type}</Text> {endpoint.label}
          {objectName ? ` · ${objectName}` : ''}
        </Text>
      )}
      {response.kind === 'text' ? (
        <TextPreview
          key={url}
          raw={response.raw}
          surfaceReserveRows={textPreviewSurfaceReserveRows}
        />
      ) : (
        <Box
          marginTop={1}
          flexDirection="column"
        >
          <SummaryList summary={summary} />
        </Box>
      )}
    </Box>
  );

  const title = endpoint
    ? `${endpoint.type} ${endpoint.label}`
    : `${response.namespace || response.kind}:${response.rootElement || 'response'}`;

  return {
    title,
    icon: response.kind === 'text' ? '📝' : '📄',
    color: endpoint ? 'green' : 'cyan',
    subtitle: response.kind,
    content,
    menu,
    footer: `[o] raw body | [e] Eclipse ADT | ${response.links.length} links`,
  };
}

/**
 * Collect one interesting scalar field into the summary (dedup + allow-list).
 */
function isScalar(value: unknown): value is string | number | boolean {
  return ['string', 'number', 'boolean'].includes(typeof value);
}

function collectSummaryAttr(
  summary: SummaryItem[],
  seen: Set<string>,
  key: string,
  value: unknown,
): void {
  if (!isScalar(value)) return;

  const cleanKey = key.replace('@_', '').replace(/^\w+:/, '');
  if (seen.has(cleanKey) || cleanKey === 'version' || cleanKey === 'encoding')
    return;
  seen.add(cleanKey);

  const important = [
    'number',
    'owner',
    'desc',
    'description',
    'status',
    'status_text',
    'type',
    'target',
    'name',
    'uri',
  ];
  if (important.some((field) => cleanKey.includes(field))) {
    summary.push({ key: cleanKey, value: String(value) });
  }
}

/**
 * Extract key fields for summary display
 */
function extractSummary(data: Record<string, unknown>): SummaryItem[] {
  const summary: SummaryItem[] = [];
  const seen = new Set<string>();

  function extract(obj: unknown): void {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      obj.forEach((item) => extract(item));
      return;
    }

    const record = obj as Record<string, unknown>;
    for (const [key, value] of Object.entries(record)) {
      if (key.includes('link') || key === '?xml') continue;
      collectSummaryAttr(summary, seen, key, value);
      if (typeof value === 'object') extract(value);
    }
  }

  extract(data);
  return summary.slice(0, 8);
}
