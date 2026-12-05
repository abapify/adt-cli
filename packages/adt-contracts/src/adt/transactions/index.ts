/**
 * Discovery-mediated read-only contracts for transactions (R3TR TRAN).
 *
 * Eclipse evidence: `com.sap.adt.genericobjecttypes` publishes the exact Atom
 * category `http://www.sap.com/wbobj/trant` / `trant`; the blue REST filter
 * uses blues v1/v2 XML for object-root properties and `application/json` for
 * `/source/main`. No Eclipse platform `wbobj2` path is exposed here.
 */

import { contract, http } from '../../base';
import { blueSource, type InferTypedSchema } from '../../schemas';
import { appendObjectNamePathSegment } from '../object-path';

/** Object-root envelope shared by blue generic object types. */
export type TransactionMetadataResponse = InferTypedSchema<typeof blueSource>;
export type TransactionMetadataPayload =
  TransactionMetadataResponse['blueSource'];

/** AFF v1 transaction fields required by the narrow dialog/report slice. */
export interface TransactionAffV1 {
  formatVersion: '1';
  header: {
    description: string;
    originalLanguage: string;
    abapLanguageVersion?: string;
  };
  generalInformation: {
    transactionType:
      | 'dialogTransaction'
      | 'ooTransaction'
      | 'parameterTransaction'
      | 'reportTransaction'
      | 'variantTransaction';
    lockStatus?: 'locked' | 'notLocked';
    dialogTransaction?: {
      programName?: string;
      programDynnr?: string;
      stvMaintenanceMode?: 'allowed' | 'notAllowed';
    };
    reportTransaction?: {
      reportName?: string;
      reportDynnr?: string;
      reportVariantName?: string;
    };
  };
  userInterface?: {
    uiAttributes?: {
      inheritanceMode?: 'active' | 'inactive';
      uiClassification?: 'professionalUserTransaction' | 'easyWebTransaction';
      iacServiceName?: string;
      pervasiveMode?: 'disabled' | 'enabled';
      webguiMode?: 'supported' | 'notSupported';
      platinMode?: 'supported' | 'notSupported';
      win32Mode?: 'supported' | 'notSupported';
    };
  };
  /** Additional AFF sections are intentionally not part of this narrow slice. */
  [key: string]: unknown;
}

export class TransactionAffValidationError extends Error {
  readonly code = 'TRAN_AFF_INVALID';

  constructor(path: string) {
    super(`Transaction AFF JSON is invalid or incomplete at ${path}.`);
    this.name = 'TransactionAffValidationError';
  }
}

function invalidAff(path: string): never {
  throw new TransactionAffValidationError(path);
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
    optionalEnum(
      attributes,
      key,
      key === 'pervasiveMode'
        ? ['disabled', 'enabled']
        : ['supported', 'notSupported'],
      `userInterface.uiAttributes.${key}`,
    );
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

export const transactionAffV1Schema = {
  _infer: undefined as unknown as TransactionAffV1,
  parse: (raw: string): TransactionAffV1 =>
    validateTransactionAffV1(JSON.parse(raw)),
} as const;

export interface TransactionReadParams {
  /** Discovery-resolved, pre-validated collection path under `/sap/bc/adt/`. */
  collectionUri: string;
  /** SAP transaction code; lowercased and encoded as exactly one path segment. */
  name: string;
}

export function transactionObjectPath(params: TransactionReadParams): string {
  return appendObjectNamePathSegment(params.collectionUri, params.name);
}

export function transactionSourcePath(params: TransactionReadParams): string {
  return `${transactionObjectPath(params)}/source/main`;
}

const propertiesAccept =
  'application/vnd.sap.adt.blues.v2+xml, application/vnd.sap.adt.blues.v1+xml';

export const transactionsDiscoveryContract = contract({
  get: (params: TransactionReadParams) =>
    http.get(transactionObjectPath(params), {
      responses: { 200: blueSource },
      headers: { Accept: propertiesAccept },
    }),
  getSource: (params: TransactionReadParams) =>
    http.get(transactionSourcePath(params), {
      responses: { 200: transactionAffV1Schema },
      headers: { Accept: 'application/json' },
    }),
});

export type TransactionsDiscoveryContract =
  typeof transactionsDiscoveryContract;
