import {
  hasUnpairedSurrogate,
  sicfObjectPath,
  type AdtClientType,
  type HttpServiceResponse,
} from '@abapify/adt-contracts';
import {
  isControlCharacter,
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';

const HTTP_SERVICE_CATEGORY_SCHEME = 'http://www.sap.com/adt/connectivity';
const HTTP_SERVICE_CATEGORY_TERM = 'http';

export type HttpServiceUnsupportedErrorCode =
  | 'SICF_DISCOVERY_COLLECTION_MISSING'
  | 'SICF_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'SICF_DISCOVERY_HREF_UNSAFE'
  | 'SICF_OBJECT_NAME_INVALID';

/**
 * Typed fail-closed error for HTTP-service discovery resolution.
 *
 * HTTP services backing direct SICF rows have no official static public
 * collection path in the Eclipse plugin evidence, so absence or unsafe
 * discovery evidence is unsupported rather than a cue to guess a route.
 */
export class HttpServiceUnsupportedError extends Error {
  readonly code: HttpServiceUnsupportedErrorCode;

  constructor(params: {
    code: HttpServiceUnsupportedErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.name = 'HttpServiceUnsupportedError';
  }
}

export interface HttpServiceReadResult {
  response: HttpServiceResponse;
  collectionUri: string;
  objectUri: string;
}

function unsupportedHref(): never {
  throw new HttpServiceUnsupportedError({
    code: 'SICF_DISCOVERY_HREF_UNSAFE',
    message:
      'ADT discovery HTTP-service collection href is not a safe server-relative SAP ADT path.',
  });
}

function unsupportedObjectName(): never {
  throw new HttpServiceUnsupportedError({
    code: 'SICF_OBJECT_NAME_INVALID',
    message:
      'HTTP service object name must be a non-empty object name without leading/trailing whitespace, control characters, path separators, or dot segments.',
  });
}

/**
 * SICF names differ from the shared discovery object rule: the classic CTS
 * `R3TR SICF` key is the ICF service name padded to 15 characters with
 * internal ASCII spaces followed by the 25-character parent GUID, so internal
 * spaces are valid and are URI-encoded into the one path segment.
 */
export function hasInvalidSicfServiceName(name: unknown): boolean {
  if (typeof name !== 'string') return true;
  if (name.length === 0) return true;
  if (name !== name.trim()) return true;
  if (isControlCharacter(name)) return true;
  if (hasUnpairedSurrogate(name)) return true;
  if (
    name.includes('/') ||
    name.includes('\\') ||
    name.includes('?') ||
    name.includes('#')
  ) {
    return true;
  }
  return name === '.' || name === '..';
}

export function validateHttpServiceCollectionHref(href: unknown): string {
  return validateDiscoveryObjectCollectionHref(href, unsupportedHref);
}

/**
 * Discovery-mediated read service for HTTP services backing direct SICF rows.
 *
 * This mirrors the Eclipse `BlueObjectTypeUtil.getUriFromObjTypeInfo`
 * algorithm: locate the discovery resource by exact Atom category scheme+term,
 * then append the lowercase object name as one encoded path segment. It never
 * derives public REST paths from AFF/platform `wbobj2` paths.
 */
export class HttpServicesService {
  private collectionUriPromise?: Promise<string>;

  constructor(private readonly adt: AdtClientType) {}

  async resolveCollectionUri(): Promise<string> {
    this.collectionUriPromise ??= resolveDiscoveryObjectCollectionUri(
      this.adt,
      {
        categoryScheme: HTTP_SERVICE_CATEGORY_SCHEME,
        categoryTerm: HTTP_SERVICE_CATEGORY_TERM,
        missing: () => {
          throw new HttpServiceUnsupportedError({
            code: 'SICF_DISCOVERY_COLLECTION_MISSING',
            message:
              'ADT discovery does not expose an HTTP-service collection for scheme http://www.sap.com/adt/connectivity and term http.',
          });
        },
        ambiguous: () => {
          throw new HttpServiceUnsupportedError({
            code: 'SICF_DISCOVERY_COLLECTION_AMBIGUOUS',
            message:
              'ADT discovery exposes ambiguous HTTP-service collection hrefs.',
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

  async get(name: string): Promise<HttpServiceReadResult> {
    if (hasInvalidSicfServiceName(name)) {
      unsupportedObjectName();
    }

    const collectionUri = await this.resolveCollectionUri();
    const params = { collectionUri, name };
    const response = await this.adt.sicf.get(params);
    return {
      response,
      collectionUri,
      objectUri: sicfObjectPath(params),
    };
  }
}

export function createHttpServicesService(
  adt: AdtClientType,
): HttpServicesService {
  return new HttpServicesService(adt);
}
