import {
  setGetParameterObjectPath,
  type AdtClientType,
  type SetGetParameterResponse,
} from '@abapify/adt-contracts';
import {
  hasInvalidDiscoveryObjectName,
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';

const PARAMETER_CATEGORY_SCHEME = 'http://www.sap.com/wbobj/setgetparameters';
const PARAMETER_CATEGORY_TERM = 'parar';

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

export function validateSetGetParameterCollectionHref(href: unknown): string {
  return validateDiscoveryObjectCollectionHref(href, unsupportedHref);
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
    return resolveDiscoveryObjectCollectionUri(this.adt, {
      categoryScheme: PARAMETER_CATEGORY_SCHEME,
      categoryTerm: PARAMETER_CATEGORY_TERM,
      missing: () => {
        throw new SetGetParameterUnsupportedError({
          code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
          message:
            'ADT discovery does not expose a SET/GET parameter collection for scheme http://www.sap.com/wbobj/setgetparameters and term parar.',
        });
      },
      ambiguous: () => {
        throw new SetGetParameterUnsupportedError({
          code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_AMBIGUOUS',
          message:
            'ADT discovery exposes ambiguous SET/GET parameter collection hrefs.',
        });
      },
      unsafeHref: unsupportedHref,
    });
  }

  async get(name: string): Promise<SetGetParameterReadResult> {
    if (hasInvalidDiscoveryObjectName(name)) {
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
