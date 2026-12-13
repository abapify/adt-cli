import {
  hasUnpairedSurrogate,
  trimTrailingPathSlashes,
  type AdtClientType,
} from '@abapify/adt-contracts';
import { assertAdtUri } from './source-history';

/**
 * Shared validation/resolution for object types whose public collection URI is
 * owned by ADT discovery rather than a static plugin-declared REST path.
 *
 * The type-specific services own their public error types and messages; this
 * seam owns only the safety mechanics so PARA and SUSO cannot drift apart.
 */

interface DiscoveryCollection {
  href: unknown;
  category?: { term?: string; scheme?: string }[];
}

interface DiscoveryWorkspace {
  collection?: DiscoveryCollection[];
}

export interface DiscoveryObjectResolutionPolicy {
  categoryScheme: string;
  categoryTerm: string;
  missing: () => never;
  ambiguous: () => never;
  unsafeHref: () => never;
}

export function hasWhitespaceOrControl(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) continue;
    if (codePoint <= 0x1f) return true;
    if (codePoint >= 0x7f && codePoint <= 0x9f) return true;
    if (/\s/u.test(character)) return true;
  }
  return false;
}

/**
 * C0/C1 controls and Unicode whitespace are never valid CTS key bytes; only
 * the ASCII space 0x20 is a legal internal whitespace for classic padded
 * composite CTS keys (SUSH service names, SICF service keys).
 */
export function isControlCharacter(name: string): boolean {
  return [...name].some((character) => {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) return false;
    if (codePoint <= 0x1f) return true;
    // C1 controls (0x7f..0x9f) are never valid CTS key bytes.
    if (codePoint >= 0x7f && codePoint <= 0x9f) return true;
    // Only the ASCII space 0x20 is a legal internal whitespace: classic CTS
    // keys pad composite keys with 0x20 bytes. Every other Unicode
    // whitespace (NBSP, en quad, ...) is rejected.
    return /\s/u.test(character) && character !== ' ';
  });
}

interface HrefEvidence {
  raw: string;
}

function decodedPathForValidation(evidence: HrefEvidence): string | undefined {
  const path = evidence.raw.split(/[?#]/, 1)[0] ?? '';
  try {
    return decodeURIComponent(path);
  } catch {
    return undefined;
  }
}

function hasInvalidHrefShape(evidence: HrefEvidence): boolean {
  const href = evidence.raw;
  if (href.length === 0) return true;
  if (href !== href.trim()) return true;
  if (hasWhitespaceOrControl(href)) return true;
  return href.includes('?') || href.includes('#');
}

function hasUnsafeDecodedHrefPath(evidence: HrefEvidence): boolean {
  const decodedPath = decodedPathForValidation(evidence);
  if (decodedPath === undefined) return true;
  if (decodedPath.includes('?')) return true;
  if (decodedPath.includes('#')) return true;
  if (decodedPath.includes('\\')) return true;
  return hasWhitespaceOrControl(decodedPath);
}

function isSafeCollectionHref(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  const evidence = { raw: href };
  if (hasInvalidHrefShape(evidence)) return false;
  return !hasUnsafeDecodedHrefPath(evidence);
}

/**
 * Validate and normalize a discovery-owned collection href.
 *
 * `assertAdtUri` supplies the existing source-history traversal, encoding,
 * fragment, backslash, authority, and `/sap/bc/adt/` protections. This layer
 * adds the no-query/no-whitespace policy and trims trailing slashes before the
 * caller appends exactly one object-name segment.
 */
export function validateDiscoveryObjectCollectionHref(
  href: unknown,
  unsafeHref: () => never,
): string {
  if (!isSafeCollectionHref(href)) {
    unsafeHref();
  }

  try {
    assertAdtUri(href);
    return assertAdtUri(trimTrailingPathSlashes(href));
  } catch {
    unsafeHref();
  }
}

function isDotSegment(segment: string): boolean {
  return segment === '.' || segment === '..';
}

/**
 * Runtime object-name validation for typed and untyped JavaScript callers.
 * Slash-bearing SAP namespace names are allowed because they are encoded into
 * exactly one path segment; dot segments and backslashes are not.
 */
export function hasInvalidDiscoveryObjectName(name: unknown): boolean {
  if (typeof name !== 'string' || name.trim().length === 0) return true;
  if (name.includes('\\')) return true;
  if (hasUnpairedSurrogate(name)) return true;
  if (hasWhitespaceOrControl(name)) return true;
  return name.split('/').some(isDotSegment);
}

function categoryMatches(
  collection: { category?: { term?: string; scheme?: string }[] },
  policy: DiscoveryObjectResolutionPolicy,
): boolean {
  return (collection.category ?? []).some(
    (category) =>
      category.scheme === policy.categoryScheme &&
      category.term === policy.categoryTerm,
  );
}

/** Resolve exactly one exact-category collection href, or fail closed. */
export async function resolveDiscoveryObjectCollectionUri(
  adt: AdtClientType,
  policy: DiscoveryObjectResolutionPolicy,
): Promise<string> {
  const discovery = await adt.discovery.getDiscovery();
  const workspaces = (discovery.service.workspace ??
    []) as DiscoveryWorkspace[];
  const collections = workspaces.flatMap(
    (workspace) => workspace.collection ?? [],
  );
  const matches = new Set(
    collections
      .filter((collection) => categoryMatches(collection, policy))
      .map((collection) => collection.href),
  );

  if (matches.size === 0) {
    policy.missing();
  }
  if (matches.size !== 1) {
    policy.ambiguous();
  }

  return validateDiscoveryObjectCollectionHref(
    [...matches][0],
    policy.unsafeHref,
  );
}
