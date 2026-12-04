import {
  enhancementImplementationObjectPath,
  type AdtClientType,
  type BadiResponse,
} from '@abapify/adt-contracts';
import {
  hasInvalidDiscoveryObjectName,
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';

const ENHANCEMENT_CATEGORY_SCHEME = 'http://www.sap.com/wbobj/enhancements';
const ENHANCEMENT_CATEGORY_TERM = 'enhoxhh';

export type EnhancementImplementationUnsupportedErrorCode =
  | 'ENHO_DISCOVERY_COLLECTION_MISSING'
  | 'ENHO_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'ENHO_DISCOVERY_HREF_UNSAFE'
  | 'ENHO_OBJECT_NAME_INVALID';

/**
 * Typed fail-closed error for ENHO/XHH discovery resolution.
 *
 * The Eclipse plugin evidence publishes the Atom discovery category for
 * enhoxhh, but its platform `wbobj2` path is not public REST evidence. Absence
 * or unsafe discovery evidence is therefore unsupported rather than a cue to
 * guess a route.
 */
export class EnhancementImplementationUnsupportedError extends Error {
  readonly code: EnhancementImplementationUnsupportedErrorCode;

  constructor(params: {
    code: EnhancementImplementationUnsupportedErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.name = 'EnhancementImplementationUnsupportedError';
  }
}

export interface EnhancementImplementationReadResult {
  response: BadiResponse;
  collectionUri: string;
  objectUri: string;
}

function unsupportedHref(): never {
  throw new EnhancementImplementationUnsupportedError({
    code: 'ENHO_DISCOVERY_HREF_UNSAFE',
    message:
      'ADT discovery ENHO/XHH collection href is not a safe server-relative SAP ADT path.',
  });
}

function unsupportedObjectName(): never {
  throw new EnhancementImplementationUnsupportedError({
    code: 'ENHO_OBJECT_NAME_INVALID',
    message:
      'Enhancement implementation object name must be a non-empty object name without whitespace, control characters, dot segments, or backslashes.',
  });
}

export function validateEnhancementImplementationCollectionHref(
  href: unknown,
): string {
  return validateDiscoveryObjectCollectionHref(href, unsupportedHref);
}

/**
 * Discovery-mediated read service for BAdI enhancement implementations.
 *
 * This mirrors the Eclipse `BlueObjectTypeUtil.getUriFromObjTypeInfo`
 * algorithm: locate the discovery resource by exact Atom category scheme+term,
 * then append the lowercase object name as one encoded path segment.
 */
export class EnhancementImplementationsService {
  private collectionUriPromise?: Promise<string>;

  constructor(private readonly adt: AdtClientType) {}

  async resolveCollectionUri(): Promise<string> {
    this.collectionUriPromise ??= resolveDiscoveryObjectCollectionUri(
      this.adt,
      {
        categoryScheme: ENHANCEMENT_CATEGORY_SCHEME,
        categoryTerm: ENHANCEMENT_CATEGORY_TERM,
        missing: () => {
          throw new EnhancementImplementationUnsupportedError({
            code: 'ENHO_DISCOVERY_COLLECTION_MISSING',
            message:
              'ADT discovery does not expose an ENHO/XHH collection for scheme http://www.sap.com/wbobj/enhancements and term enhoxhh.',
          });
        },
        ambiguous: () => {
          throw new EnhancementImplementationUnsupportedError({
            code: 'ENHO_DISCOVERY_COLLECTION_AMBIGUOUS',
            message:
              'ADT discovery exposes ambiguous ENHO/XHH collection hrefs.',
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

  async get(name: string): Promise<EnhancementImplementationReadResult> {
    if (hasInvalidDiscoveryObjectName(name)) {
      unsupportedObjectName();
    }

    const collectionUri = await this.resolveCollectionUri();
    const params = { collectionUri, name };
    const response = await this.adt.enhancements.enhoxhhDiscovery.get(params);
    return {
      response,
      collectionUri,
      objectUri: enhancementImplementationObjectPath(params),
    };
  }
}

export function createEnhancementImplementationsService(
  adt: AdtClientType,
): EnhancementImplementationsService {
  return new EnhancementImplementationsService(adt);
}
