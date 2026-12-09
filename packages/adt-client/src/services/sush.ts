import {
  hasUnpairedSurrogate,
  sushObjectPath,
  type AdtClientType,
  type AuthorizationDefaultResponse,
} from '@abapify/adt-contracts';
import {
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';

const AUTHORIZATION_DEFAULT_CATEGORY_SCHEME = 'http://www.sap.com/aps/iam';
const AUTHORIZATION_DEFAULT_CATEGORY_TERM = 'sush';

export type AuthorizationDefaultUnsupportedErrorCode =
  | 'SUSH_DISCOVERY_COLLECTION_MISSING'
  | 'SUSH_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'SUSH_DISCOVERY_HREF_UNSAFE'
  | 'SUSH_OBJECT_NAME_INVALID';

/**
 * Typed fail-closed error for SUSH discovery resolution.
 *
 * SUSH has no official static public collection path in the Eclipse plugin
 * evidence, so absence or unsafe discovery evidence is unsupported rather
 * than a cue to guess a route.
 */
export class AuthorizationDefaultUnsupportedError extends Error {
  readonly code: AuthorizationDefaultUnsupportedErrorCode;

  constructor(params: {
    code: AuthorizationDefaultUnsupportedErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.name = 'AuthorizationDefaultUnsupportedError';
  }
}

export interface AuthorizationDefaultReadResult {
  response: AuthorizationDefaultResponse;
  collectionUri: string;
  objectUri: string;
}

function unsupportedHref(): never {
  throw new AuthorizationDefaultUnsupportedError({
    code: 'SUSH_DISCOVERY_HREF_UNSAFE',
    message:
      'ADT discovery SUSH collection href is not a safe server-relative SAP ADT path.',
  });
}

function unsupportedObjectName(): never {
  throw new AuthorizationDefaultUnsupportedError({
    code: 'SUSH_OBJECT_NAME_INVALID',
    message:
      'Authorization default name must be a non-empty object name without leading/trailing whitespace, control characters, path separators, or dot segments.',
  });
}

function isControlCharacter(name: string): boolean {
  return [...name].some((character) => {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) return false;
    if (codePoint <= 0x1f) return true;
    // C1 controls (0x7f..0x9f) are never valid CTS key bytes.
    if (codePoint >= 0x7f && codePoint <= 0x9f) return true;
    // Only the ASCII space 0x20 is a legal internal whitespace: classic CTS
    // keys pad the service name to 30 characters with 0x20 bytes. Every
    // other Unicode whitespace (NBSP, en quad, ...) is rejected.
    return /\s/u.test(character) && character !== ' ';
  });
}

/**
 * SUSH names differ from the shared discovery object rule: classic CTS keys
 * are 30-character names padded to 30 with internal ASCII spaces plus a
 * two-character type suffix (e.g. `ZFM_DEMO_AUTH                 RF`), so
 * internal spaces are valid and are URI-encoded into the one path segment.
 */
/** Path-separator and fragment characters never appear inside the single
 * encoded SUSH key segment. */
const SUSH_NAME_UNSAFE_CHARS = /[/\\?#]/;

export function hasInvalidAuthorizationDefaultName(name: unknown): boolean {
  if (typeof name !== 'string') return true;
  if (name.length === 0) return true;
  if (name !== name.trim()) return true;
  if (isControlCharacter(name)) return true;
  if (hasUnpairedSurrogate(name)) return true;
  if (SUSH_NAME_UNSAFE_CHARS.test(name)) return true;
  return name === '.' || name === '..';
}

export function validateAuthorizationDefaultCollectionHref(
  href: unknown,
): string {
  return validateDiscoveryObjectCollectionHref(href, unsupportedHref);
}

/**
 * Discovery-mediated read service for authorization defaults.
 *
 * This mirrors the Eclipse `BlueObjectTypeUtil.getUriFromObjTypeInfo`
 * algorithm: locate the discovery resource by exact Atom category scheme+term,
 * then append the lowercase object name as one encoded path segment. It never
 * derives public REST paths from AFF/platform `wbobj` paths.
 */
export class AuthorizationDefaultsService {
  /** Memoized discovery resolution: concurrent SUSH rows share one
   * discovery request, and a failed resolution is evicted so the next
   * call retries instead of replaying the rejection. */
  private collectionUriPromise?: Promise<string>;

  constructor(private readonly adt: AdtClientType) {}

  async resolveCollectionUri(): Promise<string> {
    this.collectionUriPromise ??= resolveDiscoveryObjectCollectionUri(
      this.adt,
      {
        categoryScheme: AUTHORIZATION_DEFAULT_CATEGORY_SCHEME,
        categoryTerm: AUTHORIZATION_DEFAULT_CATEGORY_TERM,
        missing: () => {
          throw new AuthorizationDefaultUnsupportedError({
            code: 'SUSH_DISCOVERY_COLLECTION_MISSING',
            message:
              'ADT discovery does not expose an authorization default collection for scheme http://www.sap.com/aps/iam and term sush.',
          });
        },
        ambiguous: () => {
          throw new AuthorizationDefaultUnsupportedError({
            code: 'SUSH_DISCOVERY_COLLECTION_AMBIGUOUS',
            message:
              'ADT discovery exposes ambiguous authorization default collection hrefs.',
          });
        },
        unsafeHref: unsupportedHref,
      },
    ).catch((error: unknown) => {
      this.collectionUriPromise = undefined;
      throw error;
    });
    return this.collectionUriPromise;
  }

  async get(name: string): Promise<AuthorizationDefaultReadResult> {
    if (hasInvalidAuthorizationDefaultName(name)) {
      unsupportedObjectName();
    }

    const collectionUri = await this.resolveCollectionUri();
    const params = { collectionUri, name };
    const response = await this.adt.sush.get(params);
    return {
      response,
      collectionUri,
      objectUri: sushObjectPath(params),
    };
  }
}

export function createAuthorizationDefaultsService(
  adt: AdtClientType,
): AuthorizationDefaultsService {
  return new AuthorizationDefaultsService(adt);
}
