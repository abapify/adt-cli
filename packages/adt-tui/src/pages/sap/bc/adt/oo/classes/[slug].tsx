/**
 * Typed read-only ABAP class page.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import type {
  MenuItem,
  PageProps,
  PageResult,
} from '../../../../../../lib/types';
import { getActionName } from '../../../../../../lib/parser';
import { resolveAdtHref } from '../../../../../../lib/resolve-href';
import { loadClass, type ClassMetadata } from './[slug].loader';

function yesNo(value: boolean | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value ? 'yes' : 'no';
}

function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  return value === '';
}

function textField(label: string, value: unknown): React.ReactNode {
  if (isEmptyValue(value)) return null;
  return (
    <Text key={label}>
      <Text color="yellow">{label}:</Text> {String(value)}
    </Text>
  );
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function includeTypeOf(value: unknown): string {
  return typeof value === 'string' && value ? value : 'include';
}

interface LinkMenuItemInput {
  menu: MenuItem[];
  seen: Set<string>;
  url: string;
  href: string | undefined;
  label: string;
  icon: string;
  info?: string;
}

function addLinkMenuItem(input: LinkMenuItemInput): void {
  if (!input.href) return;
  const resolved = resolveAdtHref(input.url, input.href);
  if (input.seen.has(resolved)) return;
  input.seen.add(resolved);
  input.menu.push({
    key: `link-${resolved}`,
    label: input.label,
    icon: input.icon,
    href: resolved,
    info: input.info,
  });
}

function classIncludes(
  cls: ClassMetadata,
): NonNullable<ClassMetadata['include']> {
  return asArray(cls.include);
}

function buildClassMenu(
  url: string,
  cls: ClassMetadata,
  response: PageProps['response'],
): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];
  const seen = new Set<string>();

  for (const include of classIncludes(cls)) {
    const includeType = includeTypeOf(include.includeType);
    addLinkMenuItem({
      menu,
      seen,
      url,
      href: include.sourceUri ?? `includes/${includeType}`,
      label: `Source: ${includeType}`,
      icon: '📝',
      info: include.version,
    });
  }

  const objectStructure = response.links.find((link) =>
    link.rel.endsWith('/objectstructure'),
  );
  addLinkMenuItem({
    menu,
    seen,
    url,
    href: objectStructure?.href,
    label: 'Object Structure',
    icon: '🌳',
  });

  if (cls.packageRef?.uri) {
    addLinkMenuItem({
      menu,
      seen,
      url,
      href: cls.packageRef.uri,
      label: `Package: ${cls.packageRef.name ?? cls.packageRef.uri}`,
      icon: '📦',
    });
  }

  const related = [
    ['superClassRef', 'Super Class', '⬆️'],
    ['messageClassRef', 'Message Class', '💬'],
    ['rootEntityRef', 'Root Entity', '🧩'],
  ] as const;
  for (const [field, label, icon] of related) {
    const ref = cls[field];
    if (ref?.uri) {
      addLinkMenuItem({
        menu,
        seen,
        url,
        href: ref.uri,
        label: `${label}: ${ref.name ?? ref.uri}`,
        icon,
      });
    }
  }

  for (const ref of cls.interfaceRef ?? []) {
    if (ref.uri) {
      addLinkMenuItem({
        menu,
        seen,
        url,
        href: ref.uri,
        label: `Interface: ${ref.name ?? ref.uri}`,
        icon: '🔌',
      });
    }
  }

  for (const link of response.links) {
    addLinkMenuItem({
      menu,
      seen,
      url,
      href: link.href,
      label: link.title || getActionName(link.rel),
      icon: '🔗',
    });
  }

  return menu;
}

function firstText(...values: Array<string | undefined>): string | undefined {
  return values.find((value) => value !== undefined && value !== '');
}

function lifecycleText(
  user: string | undefined,
  timestamp: string | undefined,
): string {
  return `${user ?? '-'} · ${timestamp ?? '-'}`;
}

function metadataRows(cls: ClassMetadata): Array<[string, unknown]> {
  const language = cls.syntaxConfiguration?.language;
  return [
    ['Description', cls.description],
    ['Type', cls.type],
    ['Visibility', cls.visibility],
    ['Category', cls.category],
    ['Final', yesNo(cls.final)],
    ['Abstract', yesNo(cls.abstract)],
    ['Package', cls.packageRef?.name],
    ['Responsible', cls.responsible],
    ['Version', cls.version],
    ['Master Language', cls.masterLanguage],
    ['Language', cls.language],
    [
      'ABAP Language',
      firstText(language?.description, cls.abapLanguageVersion),
    ],
    ['Created', lifecycleText(cls.createdBy, cls.createdAt)],
    ['Changed', lifecycleText(cls.changedBy, cls.changedAt)],
  ];
}

function ClassContent({ cls }: Readonly<{ cls: ClassMetadata }>) {
  return (
    <Box flexDirection="column">
      {metadataRows(cls).map(([label, value]) => textField(label, value))}
      <Text dimColor>Includes: {classIncludes(cls).length}</Text>
    </Box>
  );
}

export function classPage({ url, response }: PageProps): PageResult | null {
  let cls: ClassMetadata;
  try {
    cls = loadClass(response.raw);
  } catch {
    return null;
  }

  return {
    title: `Class: ${cls.name}`,
    icon: '🔷',
    color: 'blue',
    subtitle: cls.visibility,
    content: <ClassContent cls={cls} />,
    menu: buildClassMenu(url, cls, response),
    footer: '[o] raw body | [e] Eclipse ADT | read-only class navigation',
  };
}

export default classPage;
