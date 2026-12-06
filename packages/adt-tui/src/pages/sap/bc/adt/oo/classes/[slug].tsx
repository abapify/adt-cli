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
import { loadClass, type ClassMetadata } from './[slug].loader';
import {
  addHypermediaItems,
  addLinkMenuItem,
  addObjectStructureItem,
  addPackageItem,
  asArray,
  firstText,
  lifecycleText,
  metadataFields,
  yesNo,
} from '../../_shared';

function includeTypeOf(value: unknown): string {
  return typeof value === 'string' && value ? value : 'include';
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

  addObjectStructureItem(menu, seen, url, response);
  addPackageItem(menu, seen, url, cls.packageRef);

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

  addHypermediaItems(menu, seen, url, response);

  return menu;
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

function ClassContent({
  cls,
}: Readonly<{ cls: ClassMetadata }>): React.ReactNode {
  return (
    <Box flexDirection="column">
      {metadataFields(metadataRows(cls))}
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
