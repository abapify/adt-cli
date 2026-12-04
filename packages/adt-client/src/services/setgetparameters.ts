import {
  setGetParameterObjectPath,
  type AdtClientType,
  type SetGetParameterResponse,
} from '@abapify/adt-contracts';
import { assertAdtUri } from './source-history';

const PARAMETER_CATEGORY_SCHEME = 'http://www.sap.com/wbobj/setgetparameters';
const PARAMETER_CATEGORY_TERM = 'parar';

function hasWhitespaceOrControl(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (
      codePoint !== undefined &&
      (codePoint <= 0x1f || codePoint === 0x7f || /\s/u.test(character))
    ) {
      return true;
    }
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
  constructor(
    readonly code: SetGetParameterUnsupportedErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SetGetParameterUnsupportedError';
  }
}

export interface SetGetParameterReadResult {
  response: SetGetParameterResponse;
  collectionUri: string;
  objectUri: string;
}

function unsupportedHref(): never {
  throw new SetGetParameterUnsupportedError(
    'SETGETPARAMETERS_DISCOVERY_HREF_UNSAFE',
    'ADT discovery PARA collection href is not a safe server-relative SAP ADT path.',
  );
}

function decodedPathForValidation(uri: string): string | undefined {
  const path = uri.split(/[?#]/, 1)[0] ?? '';
  try {
    return decodeURIComponent(path);
  } catch {
    return undefined;
  }
}

/**
 * Validate and normalize a discovery-owned collection href.
 *
 * `assertAdtUri` supplies the existing source-history traversal, encoding,
 * fragment, backslash, authority, and `/sap/bc/adt/` protections. PARA adds a
 * no-query/no-whitespace policy and trims trailing slashes before the caller
 * appends exactly one object-name segment.
 */
export function validateSetGetParameterCollectionHref(href: string): string {
  if (
    typeof href !== 'string' ||
    href.length === 0 ||
    href !== href.trim() ||
    hasWhitespaceOrControl(href) ||
    href.includes('?')
  ) {
    unsupportedHref();
  }

  try {
    assertAdtUri(href);
    const decodedPath = decodedPathForValidation(href);
    if (
      decodedPath === undefined ||
      decodedPath.includes('?') ||
      decodedPath.includes('#') ||
      decodedPath.includes('\\') ||
      hasWhitespaceOrControl(decodedPath)
    ) {
      unsupportedHref();
    }
    const normalized = href.replace(/\/+$/, '');
    return assertAdtUri(normalized);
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
    const matches = new Set<string>();

    for (const workspace of discovery.service.workspace ?? []) {
      for (const collection of workspace.collection ?? []) {
        if (categoryMatches(collection)) matches.add(collection.href);
      }
    }

    if (matches.size === 0) {
      throw new SetGetParameterUnsupportedError(
        'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
        'ADT discovery does not expose a SET/GET parameter collection for scheme http://www.sap.com/wbobj/setgetparameters and term parar.',
      );
    }
    if (matches.size !== 1) {
      throw new SetGetParameterUnsupportedError(
        'SETGETPARAMETERS_DISCOVERY_COLLECTION_AMBIGUOUS',
        'ADT discovery exposes ambiguous SET/GET parameter collection hrefs.',
      );
    }

    const href = [...matches][0];
    if (href === undefined) {
      throw new SetGetParameterUnsupportedError(
        'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
        'ADT discovery does not expose a usable SET/GET parameter collection href.',
      );
    }
    return validateSetGetParameterCollectionHref(href);
  }

  async get(name: string): Promise<SetGetParameterReadResult> {
    if (
      typeof name !== 'string' ||
      name.trim().length === 0 ||
      name === '.' ||
      name === '..'
    ) {
      throw new SetGetParameterUnsupportedError(
        'SETGETPARAMETERS_OBJECT_NAME_INVALID',
        'SET/GET parameter object name must be a non-empty object name, not a dot segment.',
      );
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
