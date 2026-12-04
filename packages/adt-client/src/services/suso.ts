import {
  susoObjectPath,
  type AdtClientType,
  type AuthorizationObjectResponse,
} from '@abapify/adt-contracts';
import {
  hasInvalidDiscoveryObjectName,
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';

const AUTHORIZATION_OBJECT_CATEGORY_SCHEME = 'http://www.sap.com/aps/iam';
const AUTHORIZATION_OBJECT_CATEGORY_TERM = 'suso';

export type AuthorizationObjectUnsupportedErrorCode =
  | 'SUSO_DISCOVERY_COLLECTION_MISSING'
  | 'SUSO_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'SUSO_DISCOVERY_HREF_UNSAFE'
  | 'SUSO_OBJECT_NAME_INVALID';

/**
 * Typed fail-closed error for SUSO discovery resolution.
 *
 * SUSO has no official static public collection path in the Eclipse plugin
 * evidence, so absence or unsafe discovery evidence is unsupported rather
 * than a cue to guess a route.
 */
export class AuthorizationObjectUnsupportedError extends Error {
  readonly code: AuthorizationObjectUnsupportedErrorCode;

  constructor(params: {
    code: AuthorizationObjectUnsupportedErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.name = 'AuthorizationObjectUnsupportedError';
  }
}

export interface AuthorizationObjectReadResult {
  response: AuthorizationObjectResponse;
  collectionUri: string;
  objectUri: string;
}

function unsupportedHref(): never {
  throw new AuthorizationObjectUnsupportedError({
    code: 'SUSO_DISCOVERY_HREF_UNSAFE',
    message:
      'ADT discovery SUSO collection href is not a safe server-relative SAP ADT path.',
  });
}

function unsupportedObjectName(): never {
  throw new AuthorizationObjectUnsupportedError({
    code: 'SUSO_OBJECT_NAME_INVALID',
    message:
      'Authorization object name must be a non-empty object name without whitespace, control characters, dot segments, or backslashes.',
  });
}

export function validateAuthorizationObjectCollectionHref(
  href: unknown,
): string {
  return validateDiscoveryObjectCollectionHref(href, unsupportedHref);
}

/**
 * Discovery-mediated read service for authorization objects.
 *
 * This mirrors the Eclipse `BlueObjectTypeUtil.getUriFromObjTypeInfo`
 * algorithm: locate the discovery resource by exact Atom category scheme+term,
 * then append the lowercase object name as one encoded path segment. It never
 * derives public REST paths from AFF/platform `wbobj` paths.
 */
export class AuthorizationObjectsService {
  constructor(private readonly adt: AdtClientType) {}

  async resolveCollectionUri(): Promise<string> {
    return resolveDiscoveryObjectCollectionUri(this.adt, {
      categoryScheme: AUTHORIZATION_OBJECT_CATEGORY_SCHEME,
      categoryTerm: AUTHORIZATION_OBJECT_CATEGORY_TERM,
      missing: () => {
        throw new AuthorizationObjectUnsupportedError({
          code: 'SUSO_DISCOVERY_COLLECTION_MISSING',
          message:
            'ADT discovery does not expose an authorization object collection for scheme http://www.sap.com/aps/iam and term suso.',
        });
      },
      ambiguous: () => {
        throw new AuthorizationObjectUnsupportedError({
          code: 'SUSO_DISCOVERY_COLLECTION_AMBIGUOUS',
          message:
            'ADT discovery exposes ambiguous authorization object collection hrefs.',
        });
      },
      unsafeHref: unsupportedHref,
    });
  }

  async get(name: string): Promise<AuthorizationObjectReadResult> {
    if (hasInvalidDiscoveryObjectName(name)) {
      unsupportedObjectName();
    }

    const collectionUri = await this.resolveCollectionUri();
    const params = { collectionUri, name };
    const response = await this.adt.suso.get(params);
    return {
      response,
      collectionUri,
      objectUri: susoObjectPath(params),
    };
  }
}

export function createAuthorizationObjectsService(
  adt: AdtClientType,
): AuthorizationObjectsService {
  return new AuthorizationObjectsService(adt);
}
