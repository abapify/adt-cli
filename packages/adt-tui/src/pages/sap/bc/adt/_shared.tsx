/**
 * Shared helpers for typed read-only OO object pages.
 */

import * as React from 'react';
import { Text } from 'ink';
import type { MenuItem, PageProps } from '../../../../lib/types';
import { getActionName } from '../../../../lib/parser';
import { resolveAdtHref } from '../../../../lib/resolve-href';

export function yesNo(value: boolean | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value ? 'yes' : 'no';
}

function isEmptyValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  return value === '';
}

export function textField(label: string, value: unknown): React.ReactNode {
  if (isEmptyValue(value)) return null;
  return (
    <Text key={label}>
      <Text color="yellow">{label}:</Text> {String(value)}
    </Text>
  );
}

export function asArray<T>(value: T | T[] | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * Normalize a leniently parsed optional object before reading optional rows.
 * The schema types mark some containers required even when the lenient XML
 * parser omits them for sparse fixture/version shapes.
 */
export function objectFields<T extends object>(
  value: T | null | undefined,
): Partial<T> {
  return value ?? {};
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

export function addLinkMenuItem(input: LinkMenuItemInput): void {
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

type Response = PageProps['response'];

export function addObjectStructureItem(
  menu: MenuItem[],
  seen: Set<string>,
  url: string,
  response: Response,
): void {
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
}

interface ObjectRef {
  uri?: string;
  name?: string;
}

export function addPackageItem(
  menu: MenuItem[],
  seen: Set<string>,
  url: string,
  ref: ObjectRef | undefined,
): void {
  if (!ref?.uri) return;
  addLinkMenuItem({
    menu,
    seen,
    url,
    href: ref.uri,
    label: `Package: ${ref.name ?? ref.uri}`,
    icon: '📦',
  });
}

export function addHypermediaItems(
  menu: MenuItem[],
  seen: Set<string>,
  url: string,
  response: Response,
): void {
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
}

export function firstText(
  ...values: Array<string | undefined>
): string | undefined {
  return values.find((value) => value !== undefined && value !== '');
}

export function lifecycleText(
  user: string | undefined,
  timestamp: string | undefined,
): string | undefined {
  if (!user && !timestamp) return undefined;
  return `${user ?? '-'} · ${timestamp ?? '-'}`;
}

export function metadataFields(
  rows: Array<[string, unknown]>,
): React.ReactNode[] {
  return rows
    .map(([label, value]) => textField(label, value))
    .filter((field) => field !== null);
}

/**
 * Stable non-index keys for repeated collection row shapes. The occurrence
 * suffix is a deterministic composite fallback when two rows have identical
 * schema-visible identity.
 */
export function stableRowKeys(): (
  kind: string,
  parts: readonly unknown[],
) => string {
  const occurrences = new Map<string, number>();
  return (kind, parts) => {
    const identity = JSON.stringify([
      kind,
      ...parts.map((part) => (part === undefined ? null : part)),
    ]);
    const occurrence = (occurrences.get(identity) ?? 0) + 1;
    occurrences.set(identity, occurrence);
    return `${identity}#${occurrence}`;
  };
}
