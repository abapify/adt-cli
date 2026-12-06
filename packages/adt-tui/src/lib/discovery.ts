/**
 * Discovery link grouping for the ADT command-center home page.
 *
 * ADT discovery is hypermedia: the exact service set varies by SAP release
 * and installed components. Grouping therefore operates on link hrefs and
 * keeps unknown services visible instead of relying on a fixed allow-list.
 */

import type { HypermediaLink } from './types';

export interface DiscoveryGroup {
  key: string;
  title: string;
  icon: string;
  links: HypermediaLink[];
}

interface GroupRule {
  key: string;
  title: string;
  icon: string;
  matches: (href: string) => boolean;
}

const hasAny = (href: string, parts: readonly string[]): boolean =>
  parts.some((part) => href.includes(part));

const RULES: readonly GroupRule[] = [
  {
    key: 'repository',
    title: 'Repository Browser',
    icon: '📚',
    matches: (href) =>
      hasAny(href, [
        '/repository/',
        '/oo/',
        '/programs/',
        '/functions/',
        '/ddic/',
        '/packages',
        '/bo/',
        '/ddic/',
      ]),
  },
  {
    key: 'transport',
    title: 'Transport Organizer',
    icon: '📦',
    matches: (href) => href.includes('/cts/'),
  },
  {
    key: 'quality',
    title: 'Quality and Checks',
    icon: '✅',
    matches: (href) => hasAny(href, ['/checkruns', '/atc', '/aunit']),
  },
  {
    key: 'workbench',
    title: 'Workbench Analysis',
    icon: '🔍',
    matches: (href) => hasAny(href, ['/abapsource/', '/navigation/']),
  },
  {
    key: 'security',
    title: 'Security and Certificates',
    icon: '🔐',
    matches: (href) => href.includes('/system/security/'),
  },
  {
    key: 'runtime',
    title: 'Runtime Diagnostics',
    icon: '🩺',
    matches: (href) => href.includes('/runtime/'),
  },
  {
    key: 'system',
    title: 'System and Session',
    icon: '⚙️',
    matches: (href) =>
      href.includes('/core/') || href.split('/').includes('user'),
  },
];

export function groupDiscoveryLinks(
  links: readonly HypermediaLink[],
): DiscoveryGroup[] {
  const groups = RULES.map((rule) => ({
    ...rule,
    links: [] as HypermediaLink[],
  }));
  const other: DiscoveryGroup = {
    key: 'other',
    title: 'Other ADT Services',
    icon: '🔗',
    links: [],
  };

  for (const link of links) {
    const group = groups.find((candidate) => candidate.matches(link.href));
    (group ?? other).links.push(link);
  }

  return [...groups, other].filter((group) => group.links.length > 0);
}
