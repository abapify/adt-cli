import {
  ktdObjectPath,
  type AdtClientType,
  type KtdDocumentResponse,
} from '@abapify/adt-contracts';
import {
  hasInvalidDiscoveryObjectName,
  isControlCharacter,
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';

const KTD_CATEGORY_SCHEME = 'http://www.sap.com/wbobj/textobj';
const KTD_CATEGORY_TERM = 'sktdtyp';

/**
 * Classic CTS `R3TR SKTD` keys carry at most 30 name characters (including
 * the `/NS/` namespace prefix form); longer runtime input can never match a
 * repository object and is rejected before discovery resolution.
 */
const KTD_NAME_MAX_LENGTH = 30;

export type KtdDocumentUnsupportedErrorCode =
  | 'SKTD_DISCOVERY_COLLECTION_MISSING'
  | 'SKTD_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'SKTD_DISCOVERY_HREF_UNSAFE'
  | 'SKTD_OBJECT_NAME_INVALID';

/**
 * Typed fail-closed error for SKTD discovery resolution.
 *
 * SKTD has no official static public collection path in the Eclipse plugin
 * evidence, so absence or unsafe discovery evidence is unsupported rather
 * than a cue to guess a route.
 */
export class KtdDocumentUnsupportedError extends Error {
  readonly code: KtdDocumentUnsupportedErrorCode;

  constructor(params: {
    code: KtdDocumentUnsupportedErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.name = 'KtdDocumentUnsupportedError';
  }
}

export interface KtdDocumentReadResult {
  response: KtdDocumentResponse;
  collectionUri: string;
  objectUri: string;
}

function unsupportedHref(): never {
  throw new KtdDocumentUnsupportedError({
    code: 'SKTD_DISCOVERY_HREF_UNSAFE',
    message:
      'ADT discovery SKTD collection href is not a safe server-relative SAP ADT path.',
  });
}

function unsupportedObjectName(): never {
  throw new KtdDocumentUnsupportedError({
    code: 'SKTD_OBJECT_NAME_INVALID',
    message:
      'Knowledge transfer document name must be a non-empty object name of at most 30 characters without leading/trailing whitespace, control characters, path separators, or dot segments.',
  });
}

export function validateKtdDocumentCollectionHref(href: unknown): string {
  return validateDiscoveryObjectCollectionHref(href, unsupportedHref);
}

/** Backslash, query and fragment characters never appear inside the single
 * encoded SKTD name segment; `/` is legal as the `/NS/` namespace prefix. */
const KTD_NAME_UNSAFE_CHARS = /[\\?#]/;

/**
 * Knowledge transfer document names follow the shared discovery object rule:
 * no internal whitespace, no backslashes or dot segments; `/NS/`-prefixed
 * namespace names are allowed because they are encoded into exactly one path
 * segment. Query/fragment separators and C1 controls are rejected outright.
 */
export function hasInvalidKtdDocumentName(name: unknown): boolean {
  if (hasInvalidDiscoveryObjectName(name)) return true;
  const value = name as string;
  if (isControlCharacter(value)) return true;
  if (KTD_NAME_UNSAFE_CHARS.test(value)) return true;
  return value.length > KTD_NAME_MAX_LENGTH;
}

/**
 * Discovery-mediated read service for knowledge transfer documents.
 *
 * This mirrors the Eclipse `BlueObjectTypeUtil.getUriFromObjTypeInfo`
 * algorithm: locate the discovery resource by exact Atom category scheme+term,
 * then append the lowercase object name as one encoded path segment. It never
 * derives public REST paths from AFF/platform `wbobj` paths.
 */
export class KtdDocumentsService {
  /** Memoized discovery resolution: concurrent SKTD rows share one
   * discovery request, and a failed resolution is evicted so the next
   * call retries instead of replaying the rejection. */
  private collectionUriPromise?: Promise<string>;

  constructor(private readonly adt: AdtClientType) {}

  async resolveCollectionUri(): Promise<string> {
    this.collectionUriPromise ??= resolveDiscoveryObjectCollectionUri(
      this.adt,
      {
        categoryScheme: KTD_CATEGORY_SCHEME,
        categoryTerm: KTD_CATEGORY_TERM,
        missing: () => {
          throw new KtdDocumentUnsupportedError({
            code: 'SKTD_DISCOVERY_COLLECTION_MISSING',
            message:
              'ADT discovery does not expose a knowledge transfer document collection for scheme http://www.sap.com/wbobj/textobj and term sktdtyp.',
          });
        },
        ambiguous: () => {
          throw new KtdDocumentUnsupportedError({
            code: 'SKTD_DISCOVERY_COLLECTION_AMBIGUOUS',
            message:
              'ADT discovery exposes ambiguous knowledge transfer document collection hrefs.',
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

  async get(name: string): Promise<KtdDocumentReadResult> {
    if (hasInvalidKtdDocumentName(name)) {
      unsupportedObjectName();
    }

    const collectionUri = await this.resolveCollectionUri();
    const params = { collectionUri, name };
    const response = await this.adt.ktd.get(params);
    return {
      response,
      collectionUri,
      objectUri: ktdObjectPath(params),
    };
  }
}

export function createKtdDocumentsService(
  adt: AdtClientType,
): KtdDocumentsService {
  return new KtdDocumentsService(adt);
}
