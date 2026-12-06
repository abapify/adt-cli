/**
 * Typed read-only ADT object structure outline.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import type {
  HypermediaLink,
  MenuItem,
  PageProps,
  PageResult,
} from '../lib/types';

interface StructureElement {
  name: string;
  type?: string;
  visibility?: string;
  level?: string;
  children: StructureElement[];
  links: HypermediaLink[];
}

interface StructureRow {
  element: StructureElement;
  depth: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordsOf(value: unknown): Record<string, unknown>[] {
  if (!value) return [];
  const values = Array.isArray(value) ? value : [value];
  return values.filter(isRecord);
}

function childRecords(
  record: Record<string, unknown>,
  localName: string,
): Record<string, unknown>[] {
  for (const [key, value] of Object.entries(record)) {
    if (key === localName || key.endsWith(`:${localName}`)) {
      return recordsOf(value);
    }
  }
  return [];
}

function attrValue(record: Record<string, unknown>, name: string): unknown {
  return (
    record[`@_${name}`] ??
    Object.entries(record).find(([key]) => key.endsWith(`:${name}`))?.[1]
  );
}

function stringAttr(
  record: Record<string, unknown>,
  name: string,
): string | undefined {
  const value = attrValue(record, name);
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function isLinkKey(key: string): boolean {
  return key === 'link' || key.endsWith(':link');
}

function hypermediaLinkOf(
  link: Record<string, unknown>,
): HypermediaLink | undefined {
  const href = link['@_href'];
  const rel = link['@_rel'];
  if (typeof href !== 'string' || typeof rel !== 'string') return undefined;
  return {
    href,
    rel,
    type: typeof link['@_type'] === 'string' ? link['@_type'] : undefined,
    title: typeof link['@_title'] === 'string' ? link['@_title'] : undefined,
  };
}

function validLinks(value: unknown): HypermediaLink[] {
  return recordsOf(value)
    .map(hypermediaLinkOf)
    .filter((link): link is HypermediaLink => link !== undefined);
}

function linksOf(record: Record<string, unknown>): HypermediaLink[] {
  return Object.entries(record).flatMap(([key, value]) =>
    isLinkKey(key) ? validLinks(value) : [],
  );
}

function parseElement(
  record: Record<string, unknown>,
): StructureElement | undefined {
  const name = stringAttr(record, 'name');
  if (!name) return undefined;
  return {
    name,
    type: stringAttr(record, 'type'),
    visibility: stringAttr(record, 'visibility'),
    level: stringAttr(record, 'level'),
    children: childRecords(record, 'objectStructureElement')
      .map(parseElement)
      .filter((child): child is StructureElement => child !== undefined),
    links: linksOf(record),
  };
}

function isObjectStructureKey(key: string): boolean {
  return (
    key === 'objectStructureElement' || key.endsWith(':objectStructureElement')
  );
}

function structureRecords(
  data: Record<string, unknown>,
): Record<string, unknown>[] {
  return Object.entries(data).flatMap(([key, value]) =>
    isObjectStructureKey(key) ? recordsOf(value) : [],
  );
}

function rootElementOf(
  data: Record<string, unknown>,
): StructureElement | undefined {
  for (const record of structureRecords(data)) {
    const element = parseElement(record);
    if (element) return element;
  }
  return undefined;
}

function flatten(element: StructureElement, depth = 0): StructureRow[] {
  const rows: StructureRow[] = [{ element, depth }];
  const visit = (current: StructureElement, currentDepth: number): void => {
    for (const child of current.children) {
      rows.push({ element: child, depth: currentDepth });
      visit(child, currentDepth + 1);
    }
  };
  visit(element, depth + 1);
  return rows;
}

function stripFragment(href: string): string {
  return href.split('#')[0];
}

export function resolveObjectStructureHref(
  currentUrl: string,
  href: string,
): string | undefined {
  const cleanHref = stripFragment(href);
  if (!cleanHref) return undefined;
  if (cleanHref.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(cleanHref)) {
    return cleanHref;
  }

  try {
    const currentPath = new URL(currentUrl, 'https://adt.invalid').pathname;
    const resolved = new URL(cleanHref, `https://adt.invalid${currentPath}`);
    return `${resolved.pathname}${resolved.search}`;
  } catch {
    return undefined;
  }
}

function bestSourceLink(element: StructureElement): HypermediaLink | undefined {
  return (
    element.links.find((link) => link.rel.endsWith('/definitionIdentifier')) ??
    element.links.find((link) =>
      link.rel.endsWith('/implementationIdentifier'),
    ) ??
    element.links.find((link) => link.rel.includes('/source'))
  );
}

function sourceLine(href: string | undefined): string | undefined {
  const fragment = href?.split('#')[1];
  if (!fragment) return undefined;
  for (const part of fragment.split(';')) {
    if (part.startsWith('start=')) {
      return part.slice('start='.length).split(',')[0];
    }
  }
  return undefined;
}

const TYPE_ICONS: Record<string, string> = {
  OA: '▪',
  OLA: '▪',
  OC: '🔷',
  OCL: '🔷',
  OCX: '🔷',
  OD: 'ƒ',
  OLD: 'ƒ',
  OM: 'ƒ',
  OT: 'T',
  OLT: 'T',
};

function iconForType(type: string | undefined): string {
  const subtype = type?.split('/').at(-1) ?? '';
  return TYPE_ICONS[subtype] ?? '•';
}

function rowInfo(row: StructureRow): string | undefined {
  const link = bestSourceLink(row.element);
  const line = sourceLine(link?.href);
  const parts = [
    row.element.type,
    row.element.visibility,
    row.element.level,
    line ? `line ${line}` : undefined,
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(' · ') : undefined;
}

function buildMenu(url: string, rows: StructureRow[]): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];

  rows.forEach((row, index) => {
    const link = bestSourceLink(row.element);
    const href = link ? resolveObjectStructureHref(url, link.href) : undefined;
    menu.push({
      key: `member-${index}-${row.element.name}`,
      label: `${'  '.repeat(row.depth)}${row.element.name}`,
      icon: iconForType(row.element.type),
      href,
      info: rowInfo(row),
    });
  });

  return menu;
}

function typeSummary(rows: StructureRow[]): string {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const type = row.element.type ?? 'unknown';
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([type, count]) => `${type}:${count}`)
    .join(' · ');
}

function ObjectStructureContent({
  rows,
}: Readonly<{ rows: StructureRow[] }>): React.ReactNode {
  return (
    <Box flexDirection="column">
      <Text>
        <Text color="yellow">Members:</Text> {rows.length}
      </Text>
      <Text>
        <Text color="yellow">Types:</Text> {typeSummary(rows)}
      </Text>
      <Text dimColor>
        Use arrows to scroll the outline; Enter opens source.
      </Text>
    </Box>
  );
}

export function objectStructurePage({
  url,
  response,
}: PageProps): PageResult | null {
  if (
    response.kind !== 'xml' ||
    response.rootElement !== 'objectStructureElement'
  ) {
    return null;
  }
  const root = rootElementOf(response.data);
  if (!root) return null;
  const rows = flatten(root);

  return {
    title: `Object Structure: ${root.name}`,
    icon: '🌳',
    color: 'green',
    subtitle: root.type,
    content: <ObjectStructureContent rows={rows} />,
    menu: buildMenu(url, rows),
    footer: '[o] raw body | [e] Eclipse ADT | read-only object structure',
  };
}
