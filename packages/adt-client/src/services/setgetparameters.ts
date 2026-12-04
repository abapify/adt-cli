import {
  setGetParameterObjectPath,
  trimTrailingPathSlashes,
  type AdtClientType,
  type SetGetParameterResponse,
} from '@abapify/adt-contracts';
import { assertAdtUri } from './source-history';

const PARAMETER_CATEGORY_SCHEME = 'http://www.sap.com/wbobj/setgetparameters';
const PARAMETER_CATEGORY_TERM = 'parar';

function hasWhitespaceOrControl(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) continue;
    if (codePoint <= 0x1f) return true;
    if (codePoint === 0x7f) return true;
    if (/\s/u.test(character)) return true;
  }
  return false;
}

export type SetGetParameterUnsupportedErrorCode =
  | 'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING'
  | 'SETGETPARAMETERS_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'SETGETPARAMETERS_DISCOVERY_HREF_UNSAFE'
  | 'SETGETPARAMETERS_OBJECT_NAME_INVALID';

/**
 * Typed fail-closed error for PARA discovery resolution.
 *
 * PARA has no official static public collection path in the Eclipse plugin
 * evidence, so absence or unsafe discovery evidence is unsupported rather
 * than a cue to guess a route.
 */
export class SetGetParameterUnsupportedError extends Error {
  readonly code: SetGetParameterUnsupportedErrorCode;

  constructor(params: {
    code: SetGetParameterUnsupportedErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.name = 'SetGetParameterUnsupportedError';
  }
}

interface DiscoveryCollection {
  href: unknown;
  category?: { term?: string; scheme?: string }[];
}

interface DiscoveryWorkspace {
  collection?: DiscoveryCollection[];
}

export interface SetGetParameterReadResult {
  response: SetGetParameterResponse;
  collectionUri: string;
  objectUri: string;
}

function unsupportedHref(): never {
  throw new SetGetParameterUnsupportedError({
    code: 'SETGETPARAMETERS_DISCOVERY_HREF_UNSAFE',
    message:
      'ADT discovery PARA collection href is not a safe server-relative SAP ADT path.',
  });
}

function unsupportedObjectName(): never {
  throw new SetGetParameterUnsupportedError({
    code: 'SETGETPARAMETERS_OBJECT_NAME_INVALID',
    message:
      'SET/GET parameter object name must be a non-empty object name without dot segments or backslashes.',
  });
}

/**
 * Validate and normalize a discovery-owned collection href.
 *
 * `assertAdtUri` supplies the existing source-history traversal, encoding,
 * fragment, backslash, authority, and `/sap/bc/adt/` protections. PARA adds a
 * no-query/no-whitespace policy and trims trailing slashes before the caller
 * appends exactly one object-name segment.
 */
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
  return href.includes('?');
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

export function validateSetGetParameterCollectionHref(href: unknown): string {
  if (!isSafeCollectionHref(href)) {
    unsupportedHref();
  }

  try {
    assertAdtUri(href);
    return assertAdtUri(trimTrailingPathSlashes(href));
  } catch {
    unsupportedHref();
  }
}

function categoryMatches(collection: {
  category?: { term?: string; scheme?: string }[];
}): boolean {
  return (collection.category ?? []).some(
    (category) =>
      category.scheme === PARAMETER_CATEGORY_SCHEME &&
      category.term === PARAMETER_CATEGORY_TERM,
  );
}

function isDotSegment(segment: string): boolean {
  return segment === '.' || segment === '..';
}

function hasInvalidObjectName(name: unknown): boolean {
  if (typeof name !== 'string' || name.trim().length === 0) return true;
  if (name.includes('\\')) return true;
  if (hasWhitespaceOrControl(name)) return true;
  return name.split('/').some(isDotSegment);
}

/**
 * Discovery-mediated read service for SET/GET parameters.
 *
 * This mirrors the Eclipse `BlueObjectTypeUtil.getUriFromObjTypeInfo`
 * algorithm: locate the discovery resource by exact Atom category scheme+term,
 * then append the lowercase object name as one encoded path segment. It never
 * derives public REST paths from AFF/platform `wbobj` paths.
 */
export class SetGetParametersService {
  constructor(private readonly adt: AdtClientType) {}

  async resolveCollectionUri(): Promise<string> {
    const discovery = await this.adt.discovery.getDiscovery();
    const workspaces = (discovery.service.workspace ??
      []) as DiscoveryWorkspace[];
    const collections = workspaces.flatMap(
      (workspace) => workspace.collection ?? [],
    );
    const matches = new Set(
      collections
        .filter((collection) => categoryMatches(collection))
        .map((collection) => collection.href),
    );

    if (matches.size === 0) {
      throw new SetGetParameterUnsupportedError({
        code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
        message:
          'ADT discovery does not expose a SET/GET parameter collection for scheme http://www.sap.com/wbobj/setgetparameters and term parar.',
      });
    }
    if (matches.size !== 1) {
      throw new SetGetParameterUnsupportedError({
        code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_AMBIGUOUS',
        message:
          'ADT discovery exposes ambiguous SET/GET parameter collection hrefs.',
      });
    }

    return validateSetGetParameterCollectionHref([...matches][0]);
  }

  async get(name: string): Promise<SetGetParameterReadResult> {
    if (hasInvalidObjectName(name)) {
      unsupportedObjectName();
    }

    const collectionUri = await this.resolveCollectionUri();
    const params = { collectionUri, name };
    const response = await this.adt.setgetparameters.get(params);
    return {
      response,
      collectionUri,
      objectUri: setGetParameterObjectPath(params),
    };
  }
}

export function createSetGetParametersService(
  adt: AdtClientType,
): SetGetParametersService {
  return new SetGetParametersService(adt);
}
