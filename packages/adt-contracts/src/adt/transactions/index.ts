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

  constructor(path: string, options?: ErrorOptions) {
    super(`Transaction AFF JSON is invalid or incomplete at ${path}.`, options);
    this.name = 'TransactionAffValidationError';
  }
}

interface RuleBase {
  required?: boolean;
}

interface ObjectRule extends RuleBase {
  type: 'object';
  fields: Record<string, ValidationRule>;
}

type ValidationRule =
  | ObjectRule
  | (RuleBase & { type: 'string' })
  | (RuleBase & { type: 'enum'; values: readonly string[] })
  | (RuleBase & { type: 'literal'; value: unknown });

const transactionAffShape: Record<string, ValidationRule> = {
  formatVersion: { type: 'literal', value: '1', required: true },
  header: {
    type: 'object',
    required: true,
    fields: {
      description: { type: 'string', required: true },
      originalLanguage: { type: 'string', required: true },
      abapLanguageVersion: { type: 'string' },
    },
  },
  generalInformation: {
    type: 'object',
    required: true,
    fields: {
      transactionType: {
        type: 'enum',
        required: true,
        values: [
          'dialogTransaction',
          'ooTransaction',
          'parameterTransaction',
          'reportTransaction',
          'variantTransaction',
        ],
      },
      lockStatus: { type: 'enum', values: ['locked', 'notLocked'] },
      dialogTransaction: {
        type: 'object',
        fields: {
          programName: { type: 'string' },
          programDynnr: { type: 'string' },
          stvMaintenanceMode: {
            type: 'enum',
            values: ['allowed', 'notAllowed'],
          },
        },
      },
      reportTransaction: {
        type: 'object',
        fields: {
          reportName: { type: 'string' },
          reportDynnr: { type: 'string' },
          reportVariantName: { type: 'string' },
        },
      },
    },
  },
  userInterface: {
    type: 'object',
    fields: {
      uiAttributes: {
        type: 'object',
        fields: {
          inheritanceMode: { type: 'enum', values: ['active', 'inactive'] },
          uiClassification: {
            type: 'enum',
            values: ['professionalUserTransaction', 'easyWebTransaction'],
          },
          iacServiceName: { type: 'string' },
          pervasiveMode: { type: 'enum', values: ['disabled', 'enabled'] },
          webguiMode: { type: 'enum', values: ['supported', 'notSupported'] },
          platinMode: { type: 'enum', values: ['supported', 'notSupported'] },
          win32Mode: { type: 'enum', values: ['supported', 'notSupported'] },
        },
      },
    },
  },
};

function invalidAff(path: string): never {
  throw new TransactionAffValidationError(path);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateObjectRule(
  value: unknown,
  rule: ObjectRule,
  path: string,
): void {
  if (!isRecord(value)) invalidAff(path);
  validateObjectFields(value, rule.fields, path);
}

function validateStringRule(
  value: unknown,
  rule: ValidationRule & { type: 'string' },
  path: string,
): void {
  if (typeof value !== 'string') invalidAff(path);
  if (rule.required !== true) return;
  if (!value.trim()) invalidAff(path);
}

function validateEnumRule(
  value: unknown,
  rule: ValidationRule & { type: 'enum' },
  path: string,
): void {
  if (typeof value !== 'string') invalidAff(path);
  if (!rule.values.includes(value)) invalidAff(path);
}

function validateRule(
  value: unknown,
  rule: ValidationRule,
  path: string,
): void {
  if (rule.type === 'object') {
    validateObjectRule(value, rule, path);
    return;
  }
  if (rule.type === 'string') {
    validateStringRule(value, rule, path);
    return;
  }
  if (rule.type === 'enum') {
    validateEnumRule(value, rule, path);
    return;
  }
  if (value !== rule.value) invalidAff(path);
}

function validateObjectFields(
  source: Record<string, unknown>,
  fields: Record<string, ValidationRule>,
  path: string,
): void {
  for (const [key, rule] of Object.entries(fields)) {
    const value = source[key];
    const fieldPath = path ? `${path}.${key}` : key;
    if (value === undefined) {
      if (rule.required === true) invalidAff(fieldPath);
      continue;
    }
    validateRule(value, rule, fieldPath);
  }
}

/** Validate the transaction AFF envelope before publishing it as typed JSON. */
export function validateTransactionAffV1(value: unknown): TransactionAffV1 {
  if (!isRecord(value)) invalidAff('root');
  validateObjectFields(value, transactionAffShape, '');
  return value as TransactionAffV1;
}

export const transactionAffV1Schema = {
  _infer: undefined as unknown as TransactionAffV1,
  parse: (raw: string): TransactionAffV1 => {
    try {
      return validateTransactionAffV1(JSON.parse(raw));
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new TransactionAffValidationError('root', { cause: error });
      }
      throw error;
    }
  },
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
