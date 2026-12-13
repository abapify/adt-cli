import {
  transactionObjectPath,
  validateTransactionAffV1,
  type AdtClientType,
  type TransactionAffV1,
  type TransactionMetadataResponse,
} from '@abapify/adt-contracts';
import {
  hasInvalidDiscoveryObjectName,
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';
import { runWithAdtResponseEvidenceCapture } from '../response-evidence';
import { verifyTransactionSnapshotConsistency } from './transaction-consistency';

const TRANSACTION_CATEGORY_SCHEME = 'http://www.sap.com/wbobj/trant';
const TRANSACTION_CATEGORY_TERM = 'trant';

export type TransactionUnsupportedErrorCode =
  | 'TRAN_DISCOVERY_COLLECTION_MISSING'
  | 'TRAN_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'TRAN_DISCOVERY_HREF_UNSAFE'
  | 'TRAN_OBJECT_NAME_INVALID';

export class TransactionUnsupportedError extends Error {
  readonly code: TransactionUnsupportedErrorCode;

  constructor(params: {
    code: TransactionUnsupportedErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.name = 'TransactionUnsupportedError';
  }
}

export interface TransactionReadResult {
  response: TransactionMetadataResponse;
  collectionUri: string;
  objectUri: string;
}

export interface TransactionSourceReadResult extends TransactionReadResult {
  source: TransactionAffV1;
}

function unsupportedHref(): never {
  throw new TransactionUnsupportedError({
    code: 'TRAN_DISCOVERY_HREF_UNSAFE',
    message:
      'ADT discovery transaction collection href is not a safe server-relative SAP ADT path.',
  });
}

function unsupportedObjectName(): never {
  throw new TransactionUnsupportedError({
    code: 'TRAN_OBJECT_NAME_INVALID',
    message:
      'Transaction code must be a non-empty object name without whitespace, control characters, dot segments, or backslashes.',
  });
}

export function validateTransactionCollectionHref(href: unknown): string {
  return validateDiscoveryObjectCollectionHref(href, unsupportedHref);
}

/** Discovery-mediated read-only access to transaction metadata and AFF JSON. */
export class TransactionsService {
  private collectionUriPromise?: Promise<string>;

  constructor(private readonly adt: AdtClientType) {}

  async resolveCollectionUri(): Promise<string> {
    this.collectionUriPromise ??= resolveDiscoveryObjectCollectionUri(
      this.adt,
      {
        categoryScheme: TRANSACTION_CATEGORY_SCHEME,
        categoryTerm: TRANSACTION_CATEGORY_TERM,
        missing: () => {
          throw new TransactionUnsupportedError({
            code: 'TRAN_DISCOVERY_COLLECTION_MISSING',
            message:
              'ADT discovery does not expose a transaction collection for scheme http://www.sap.com/wbobj/trant and term trant.',
          });
        },
        ambiguous: () => {
          throw new TransactionUnsupportedError({
            code: 'TRAN_DISCOVERY_COLLECTION_AMBIGUOUS',
            message:
              'ADT discovery exposes ambiguous transaction collection hrefs.',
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

  private async params(name: string) {
    if (hasInvalidDiscoveryObjectName(name)) unsupportedObjectName();
    return { collectionUri: await this.resolveCollectionUri(), name };
  }

  async get(name: string): Promise<TransactionReadResult> {
    const params = await this.params(name);
    const response = await this.adt.transactions.get(params);
    return {
      response,
      collectionUri: params.collectionUri,
      objectUri: transactionObjectPath(params),
    };
  }

  /**
   * Read metadata and AFF source in parallel, then require the narrow
   * Eclipse-evidenced ETag consistency token before returning them together.
   * Equal ETags are consistency evidence only: two independent GETs cannot
   * prove transactional atomicity or exclude every ABA race.
   */
  async getWithSource(name: string): Promise<TransactionSourceReadResult> {
    const params = await this.params(name);
    const objectUri = transactionObjectPath(params);
    const [response, sourceRead] = await Promise.all([
      this.adt.transactions.get(params),
      runWithAdtResponseEvidenceCapture(() =>
        this.adt.transactions.getSource(params),
      ),
    ]);
    const source = validateTransactionAffV1(sourceRead.result);
    verifyTransactionSnapshotConsistency({
      response,
      objectUri,
      sourceEvidence: sourceRead.evidence,
    });
    return {
      response,
      source,
      collectionUri: params.collectionUri,
      objectUri,
    };
  }
}

export function createTransactionsService(
  adt: AdtClientType,
): TransactionsService {
  return new TransactionsService(adt);
}
