/**
 * ADT Discovery command-center page.
 *
 * This is the read-only home surface: it turns SAP's hypermedia discovery
 * document into Eclipse-like operational areas while preserving every link
 * for follow-on navigation.
 */

import { Box, Text } from 'ink';
import type { MenuItem, PageProps, PageResult } from '../../../../lib/types';
import { groupDiscoveryLinks } from '../../../../lib/discovery';
import { getActionName } from '../../../../lib/parser';

function linkTitle(link: {
  title?: string;
  rel: string;
  href: string;
}): string {
  return link.title || getActionName(link.rel) || link.href;
}

export default function discoveryPage({ response }: PageProps): PageResult {
  const groups = groupDiscoveryLinks(response.links);
  const menu: MenuItem[] = [
    { key: 'back', label: 'Back', icon: '←', isBack: true },
  ];

  for (const group of groups) {
    for (const link of group.links) {
      menu.push({
        key: `${group.key}:${link.href}`,
        label: `${group.title} · ${linkTitle(link)}`,
        icon: group.icon,
        href: link.href,
        info: link.type,
      });
    }
  }

  const content = (
    <Box flexDirection="column">
      <Text>
        ADT discovery exposes{' '}
        <Text
          bold
          color="cyan"
        >
          {response.links.length}
        </Text>{' '}
        services in{' '}
        <Text
          bold
          color="cyan"
        >
          {groups.length}
        </Text>{' '}
        operational areas.
      </Text>
      <Box
        marginTop={1}
        flexDirection="column"
      >
        {groups.map((group) => (
          <Text key={group.key}>
            {group.icon} {group.title}:{' '}
            <Text dimColor>{group.links.length} service(s)</Text>
          </Text>
        ))}
      </Box>
      <Box marginTop={1}>
        <Text dimColor>
          Read-only first slice: follow a service link to inspect its hypermedia
          representation. Mutating actions remain outside this command center.
        </Text>
      </Box>
    </Box>
  );

  return {
    title: 'ADT Command Center',
    icon: '🧭',
    color: 'cyan',
    subtitle: 'read-only discovery',
    content,
    menu,
    footer: '[↑↓] navigate | [Enter] open service | [o] XML | [e] Eclipse ADT',
  };
}
