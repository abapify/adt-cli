import {
  transactionObjectPath,
  type AdtClientType,
  type TransactionAffV1,
  type TransactionMetadataResponse,
} from '@abapify/adt-contracts';
import {
  hasInvalidDiscoveryObjectName,
  resolveDiscoveryObjectCollectionUri,
  validateDiscoveryObjectCollectionHref,
} from './discovery-object';

const TRANSACTION_CATEGORY_SCHEME = 'http://www.sap.com/wbobj/trant';
const TRANSACTION_CATEGORY_TERM = 'trant';

export type TransactionUnsupportedErrorCode =
  | 'TRAN_DISCOVERY_COLLECTION_MISSING'
  | 'TRAN_DISCOVERY_COLLECTION_AMBIGUOUS'
  | 'TRAN_DISCOVERY_HREF_UNSAFE'
  | 'TRAN_OBJECT_NAME_INVALID'
  | 'TRAN_AFF_INVALID';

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

function invalidAff(path: string): never {
  throw new TransactionUnsupportedError({
    code: 'TRAN_AFF_INVALID',
    message: `Transaction AFF JSON is invalid or incomplete at ${path}.`,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(
  source: Record<string, unknown>,
  key: string,
  path: string,
): string {
  const value = source[key];
  if (typeof value !== 'string' || !value.trim()) invalidAff(path);
  return value;
}

function optionalString(
  source: Record<string, unknown>,
  key: string,
  path: string,
): void {
  const value = source[key];
  if (value !== undefined && typeof value !== 'string') invalidAff(path);
}

function optionalEnum(
  source: Record<string, unknown>,
  key: string,
  allowed: readonly string[],
  path: string,
): void {
  const value = source[key];
  if (value === undefined) return;
  if (typeof value !== 'string' || !allowed.includes(value)) invalidAff(path);
}

function optionalRecord(
  source: Record<string, unknown>,
  key: string,
  path: string,
): Record<string, unknown> | undefined {
  const value = source[key];
  if (value === undefined) return undefined;
  if (!isRecord(value)) invalidAff(path);
  return value;
}

function validateDialogTransaction(
  source: Record<string, unknown> | undefined,
): void {
  if (!source) return;
  optionalString(source, 'programName', 'dialogTransaction.programName');
  optionalString(source, 'programDynnr', 'dialogTransaction.programDynnr');
  optionalEnum(
    source,
    'stvMaintenanceMode',
    ['allowed', 'notAllowed'],
    'dialogTransaction.stvMaintenanceMode',
  );
}

function validateReportTransaction(
  source: Record<string, unknown> | undefined,
): void {
  if (!source) return;
  optionalString(source, 'reportName', 'reportTransaction.reportName');
  optionalString(source, 'reportDynnr', 'reportTransaction.reportDynnr');
  optionalString(
    source,
    'reportVariantName',
    'reportTransaction.reportVariantName',
  );
}

function validateUserInterface(source: unknown): void {
  if (source === undefined) return;
  if (!isRecord(source)) invalidAff('userInterface');
  const attributes = optionalRecord(
    source,
    'uiAttributes',
    'userInterface.uiAttributes',
  );
  if (!attributes) return;
  optionalEnum(
    attributes,
    'inheritanceMode',
    ['active', 'inactive'],
    'userInterface.uiAttributes.inheritanceMode',
  );
  optionalEnum(
    attributes,
    'uiClassification',
    ['professionalUserTransaction', 'easyWebTransaction'],
    'userInterface.uiAttributes.uiClassification',
  );
  optionalString(
    attributes,
    'iacServiceName',
    'userInterface.uiAttributes.iacServiceName',
  );
  for (const key of [
    'pervasiveMode',
    'webguiMode',
    'platinMode',
    'win32Mode',
  ]) {
    if (key === 'pervasiveMode') {
      optionalEnum(
        attributes,
        key,
        ['disabled', 'enabled'],
        `userInterface.uiAttributes.${key}`,
      );
    } else {
      optionalEnum(
        attributes,
        key,
        ['supported', 'notSupported'],
        `userInterface.uiAttributes.${key}`,
      );
    }
  }
}

/** Validate the transaction AFF envelope before publishing it as typed JSON. */
export function validateTransactionAffV1(value: unknown): TransactionAffV1 {
  if (!isRecord(value)) invalidAff('root');
  if (value['formatVersion'] !== '1') invalidAff('formatVersion');
  const header = optionalRecord(value, 'header', 'header');
  if (!header) invalidAff('header');
  requiredString(header, 'description', 'header.description');
  requiredString(header, 'originalLanguage', 'header.originalLanguage');
  optionalString(header, 'abapLanguageVersion', 'header.abapLanguageVersion');

  const general = optionalRecord(
    value,
    'generalInformation',
    'generalInformation',
  );
  if (!general) invalidAff('generalInformation');
  const transactionType = requiredString(
    general,
    'transactionType',
    'generalInformation.transactionType',
  );
  if (
    ![
      'dialogTransaction',
      'ooTransaction',
      'parameterTransaction',
      'reportTransaction',
      'variantTransaction',
    ].includes(transactionType)
  ) {
    invalidAff('generalInformation.transactionType');
  }
  optionalEnum(
    general,
    'lockStatus',
    ['locked', 'notLocked'],
    'generalInformation.lockStatus',
  );
  validateDialogTransaction(
    optionalRecord(
      general,
      'dialogTransaction',
      'generalInformation.dialogTransaction',
    ),
  );
  validateReportTransaction(
    optionalRecord(
      general,
      'reportTransaction',
      'generalInformation.reportTransaction',
    ),
  );
  validateUserInterface(value['userInterface']);
  return value as TransactionAffV1;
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

  async getWithSource(name: string): Promise<TransactionSourceReadResult> {
    const params = await this.params(name);
    const [response, source] = await Promise.all([
      this.adt.transactions.get(params),
      this.adt.transactions.getSource(params),
    ]);
    return {
      response,
      source: validateTransactionAffV1(source),
      collectionUri: params.collectionUri,
      objectUri: transactionObjectPath(params),
    };
  }
}

export function createTransactionsService(
  adt: AdtClientType,
): TransactionsService {
  return new TransactionsService(adt);
}
