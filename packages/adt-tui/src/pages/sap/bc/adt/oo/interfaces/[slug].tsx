/**
 * Typed read-only ABAP interface page.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import type {
  MenuItem,
  PageProps,
  PageResult,
} from '../../../../../../lib/types';
import {
  addHypermediaItems,
  addLinkMenuItem,
  addObjectStructureItem,
  addPackageItem,
  firstText,
  lifecycleText,
  metadataFields,
  yesNo,
} from '../_shared';
import { loadInterface, type InterfaceMetadata } from './[slug].loader';

function buildInterfaceMenu(
  url: string,
  intf: InterfaceMetadata,
  response: PageProps['response'],
): MenuItem[] {
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];
  const seen = new Set<string>();

  addLinkMenuItem({
    menu,
    seen,
    url,
    href: intf.sourceUri || 'source/main',
    label: 'Source: main',
    icon: '📝',
    info: intf.version,
  });
  addObjectStructureItem(menu, seen, url, response);
  addPackageItem(menu, seen, url, intf.packageRef);

  for (const ref of intf.interfaceRef ?? []) {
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

function metadataRows(intf: InterfaceMetadata): Array<[string, unknown]> {
  const language = intf.syntaxConfiguration?.language;
  return [
    ['Description', intf.description],
    ['Type', intf.type],
    ['Package', intf.packageRef?.name],
    ['Responsible', intf.responsible],
    ['Version', intf.version],
    ['Master Language', intf.masterLanguage],
    ['Language', intf.language],
    [
      'ABAP Language',
      firstText(language?.description, intf.abapLanguageVersion),
    ],
    ['Fixed Point Arithmetic', yesNo(intf.fixPointArithmetic)],
    ['Active Unicode Check', yesNo(intf.activeUnicodeCheck)],
    ['Modeled', yesNo(intf.modeled)],
    ['Created', lifecycleText(intf.createdBy, intf.createdAt)],
    ['Changed', lifecycleText(intf.changedBy, intf.changedAt)],
  ];
}

function InterfaceContent({
  intf,
}: Readonly<{ intf: InterfaceMetadata }>): React.ReactNode {
  return (
    <Box flexDirection="column">
      {metadataFields(metadataRows(intf))}
      <Text dimColor>Source: main</Text>
    </Box>
  );
}

export function interfacePage({ url, response }: PageProps): PageResult | null {
  let intf: InterfaceMetadata;
  try {
    intf = loadInterface(response.raw);
  } catch {
    return null;
  }

  return {
    title: `Interface: ${intf.name}`,
    icon: '🔌',
    color: 'cyan',
    subtitle: intf.version,
    content: <InterfaceContent intf={intf} />,
    menu: buildInterfaceMenu(url, intf, response),
    footer: '[o] raw body | [e] Eclipse ADT | read-only interface navigation',
  };
}

export default interfacePage;
