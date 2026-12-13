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

export type TransactionAffLanguageVersion =
  'standard' | 'keyUser' | 'cloudDevelopment';

export type TransactionAffFamily =
  | 'dialogTransaction'
  | 'ooTransaction'
  | 'parameterTransaction'
  | 'reportTransaction'
  | 'variantTransaction';

export interface TransactionAffDialogTransaction {
  programName?: string;
  programDynnr?: string;
  stvMaintenanceMode: 'allowed' | 'notAllowed';
}

export interface TransactionAffParameterValue {
  parameterName: string;
  parameterValue?: string;
}

export interface TransactionAffParameterTransaction {
  parParentTransactionCode: string;
  skipInitialScreenMode?: 'skip' | 'show';
  parameterValues?: TransactionAffParameterValue[];
}

export interface TransactionAffReportTransaction {
  reportName?: string;
  reportDynnr?: string;
  reportVariantName?: string;
}

export interface TransactionAffOoTransaction {
  localInProgramIndi?: boolean;
  classProgramName?: string;
  className: string;
  methodName: string;
  ooTransactionModelIndi?: boolean;
  updateMode?: 'notSet' | 'asynchronous' | 'synchronous' | 'local';
}

export interface TransactionAffVariantTransaction {
  varParentTransactionCode: string;
  transactionVariantCiIndi?: boolean;
  transactionCiVariantName?: string;
  transactionVariantName?: string;
}

export interface TransactionAffService {
  applicationName: string;
  applicationType: string;
  programId?: string;
  objectType?: string;
  objectName?: string;
  serviceType?: string;
  service?: string;
}

export interface TransactionAffTransactionRelationship {
  relationshipType: 'includeRole' | 'requiresRole';
  relatedTcode?: string;
}

export interface TransactionAffServiceRelationship {
  relationshipType: 'includeRole' | 'requiresRole';
  relatedApplicationType: string;
  relatedApplicationName: string;
  programId?: string;
  objectType?: string;
  objectName?: string;
  serviceType?: string;
  service?: string;
}

export interface TransactionAffAuthorizationFieldValue {
  authFieldName?: string;
  authFieldLowValue?: string;
  authFieldHighValue?: string;
}

export interface TransactionAffAuthorizationObject {
  authObjectName?: string;
  maintenanceStatus?:
    | 'undefined'
    | 'noDefault'
    | 'defaultWithValues'
    | 'defaultWithoutValues'
    | 'inactiveValues';
  documentation?: string;
  authObjectFieldValues?: TransactionAffAuthorizationFieldValue[];
}

export interface TransactionAffStartAuthorizationFieldValue {
  authFieldName: string;
  authFieldValue?: string;
}

export interface TransactionAffStartAuthorizationObject {
  authObjectName: string;
  authObjectFieldValues?: TransactionAffStartAuthorizationFieldValue[];
}

export interface TransactionAffAuthorizationDefaults {
  maintenanceMode:
    | 'manual'
    | 'automatic'
    | 'automaticBasisObjects'
    | 'noDefaultValues'
    | 'deprecated'
    | 'obsolete';
  defaultValuesRequired: 'yes' | 'no';
  inheritanceMode?: 'active' | 'inactive';
  documentation?: string;
  authObjects?: TransactionAffAuthorizationObject[];
}

/** AFF v1 transaction fields recognized from the upstream schema. */
export interface TransactionAffV1 {
  formatVersion: '1';
  header: {
    description: string;
    originalLanguage: string;
    abapLanguageVersion?: TransactionAffLanguageVersion;
  };
  generalInformation: {
    transactionType: TransactionAffFamily;
    lockStatus?: 'locked' | 'notLocked';
    dialogTransaction?: TransactionAffDialogTransaction;
    parameterTransaction?: TransactionAffParameterTransaction;
    reportTransaction?: TransactionAffReportTransaction;
    ooTransaction?: TransactionAffOoTransaction;
    variantTransaction?: TransactionAffVariantTransaction;
  };
  transactionServices?: TransactionAffService[];
  transactionRelationships?: TransactionAffTransactionRelationship[];
  serviceRelationships?: TransactionAffServiceRelationship[];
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
  authorizations?: {
    startAuthorizationObject?: TransactionAffStartAuthorizationObject;
    authorizationDefaults: TransactionAffAuthorizationDefaults;
  };
  /** Unknown AFF extensions are preserved for forward-compatible reads. */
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

interface StringRule extends RuleBase {
  type: 'string';
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
}

interface EnumRule extends RuleBase {
  type: 'enum';
  values: readonly string[];
}

interface LiteralRule extends RuleBase {
  type: 'literal';
  value: unknown;
}

interface BooleanRule extends RuleBase {
  type: 'boolean';
}

interface ArrayRule extends RuleBase {
  type: 'array';
  items: ValidationRule;
}

type ValidationRule =
  ObjectRule | StringRule | EnumRule | LiteralRule | BooleanRule | ArrayRule;

function stringRule(
  options: Partial<Omit<StringRule, 'type'>> = {},
): StringRule {
  return { type: 'string', ...options };
}

function enumRule(values: readonly string[], required = false): EnumRule {
  return { type: 'enum', values, ...(required ? { required } : {}) };
}

function objectRule(fields: Record<string, ValidationRule>): ObjectRule {
  return { type: 'object', fields };
}

function arrayRule(items: ValidationRule): ArrayRule {
  return { type: 'array', items };
}

const dynproRule = stringRule({ maxLength: 4, pattern: /^[0-9]+$/ });
const inheritanceModeRule = enumRule(['active', 'inactive']);
const supportedModeRule = enumRule(['supported', 'notSupported']);
const relationshipTypeRule = enumRule(['includeRole', 'requiresRole'], true);

const authorizationFieldValuesRule = arrayRule(
  objectRule({
    authFieldName: stringRule({ maxLength: 10 }),
    authFieldLowValue: stringRule({ maxLength: 40 }),
    authFieldHighValue: stringRule({ maxLength: 40 }),
  }),
);

const transactionAffShape: Record<string, ValidationRule> = {
  formatVersion: { type: 'literal', value: '1', required: true },
  header: {
    type: 'object',
    required: true,
    fields: {
      description: stringRule({ required: true, maxLength: 80 }),
      originalLanguage: stringRule({ required: true, minLength: 2 }),
      abapLanguageVersion: enumRule([
        'standard',
        'keyUser',
        'cloudDevelopment',
      ]),
    },
  },
  generalInformation: {
    type: 'object',
    required: true,
    fields: {
      transactionType: enumRule(
        [
          'dialogTransaction',
          'ooTransaction',
          'parameterTransaction',
          'reportTransaction',
          'variantTransaction',
        ],
        true,
      ),
      lockStatus: enumRule(['locked', 'notLocked']),
      dialogTransaction: objectRule({
        programName: stringRule({ maxLength: 40 }),
        programDynnr: dynproRule,
        stvMaintenanceMode: enumRule(['allowed', 'notAllowed'], true),
      }),
      parameterTransaction: objectRule({
        parParentTransactionCode: stringRule({
          required: true,
          maxLength: 20,
        }),
        skipInitialScreenMode: enumRule(['skip', 'show']),
        parameterValues: arrayRule(
          objectRule({
            parameterName: stringRule({ required: true, maxLength: 132 }),
            parameterValue: stringRule({ maxLength: 50 }),
          }),
        ),
      }),
      reportTransaction: objectRule({
        reportName: stringRule({ maxLength: 40 }),
        reportDynnr: dynproRule,
        reportVariantName: stringRule({ maxLength: 14 }),
      }),
      ooTransaction: objectRule({
        localInProgramIndi: { type: 'boolean' },
        classProgramName: stringRule({ maxLength: 40 }),
        className: stringRule({ required: true, maxLength: 30 }),
        methodName: stringRule({ required: true, maxLength: 61 }),
        ooTransactionModelIndi: { type: 'boolean' },
        updateMode: enumRule([
          'notSet',
          'asynchronous',
          'synchronous',
          'local',
        ]),
      }),
      variantTransaction: objectRule({
        varParentTransactionCode: stringRule({
          required: true,
          maxLength: 20,
        }),
        transactionVariantCiIndi: { type: 'boolean' },
        transactionCiVariantName: stringRule({ maxLength: 30 }),
        transactionVariantName: stringRule({ maxLength: 30 }),
      }),
    },
  },
  transactionServices: arrayRule(
    objectRule({
      applicationName: stringRule({ required: true, maxLength: 30 }),
      applicationType: stringRule({ required: true, maxLength: 2 }),
      programId: stringRule({ maxLength: 4 }),
      objectType: stringRule({ maxLength: 4 }),
      objectName: stringRule({ maxLength: 40 }),
      serviceType: stringRule({ maxLength: 16 }),
      service: stringRule(),
    }),
  ),
  transactionRelationships: arrayRule(
    objectRule({
      relationshipType: relationshipTypeRule,
      relatedTcode: stringRule({ maxLength: 20 }),
    }),
  ),
  serviceRelationships: arrayRule(
    objectRule({
      relationshipType: relationshipTypeRule,
      relatedApplicationType: stringRule({ required: true, maxLength: 2 }),
      relatedApplicationName: stringRule({ required: true, maxLength: 30 }),
      programId: stringRule({ maxLength: 4 }),
      objectType: stringRule({ maxLength: 4 }),
      objectName: stringRule({ maxLength: 40 }),
      serviceType: stringRule({ maxLength: 16 }),
      service: stringRule(),
    }),
  ),
  userInterface: objectRule({
    uiAttributes: objectRule({
      inheritanceMode: inheritanceModeRule,
      uiClassification: enumRule([
        'professionalUserTransaction',
        'easyWebTransaction',
      ]),
      iacServiceName: stringRule({ maxLength: 14 }),
      pervasiveMode: enumRule(['disabled', 'enabled']),
      webguiMode: supportedModeRule,
      platinMode: supportedModeRule,
      win32Mode: supportedModeRule,
    }),
  }),
  authorizations: objectRule({
    startAuthorizationObject: objectRule({
      authObjectName: stringRule({ required: true, maxLength: 10 }),
      authObjectFieldValues: arrayRule(
        objectRule({
          authFieldName: stringRule({ required: true, maxLength: 10 }),
          authFieldValue: stringRule({ maxLength: 40 }),
        }),
      ),
    }),
    authorizationDefaults: {
      type: 'object',
      required: true,
      fields: {
        maintenanceMode: enumRule(
          [
            'manual',
            'automatic',
            'automaticBasisObjects',
            'noDefaultValues',
            'deprecated',
            'obsolete',
          ],
          true,
        ),
        defaultValuesRequired: enumRule(['yes', 'no'], true),
        inheritanceMode: inheritanceModeRule,
        documentation: stringRule(),
        authObjects: arrayRule(
          objectRule({
            authObjectName: stringRule({ maxLength: 10 }),
            maintenanceStatus: enumRule([
              'undefined',
              'noDefault',
              'defaultWithValues',
              'defaultWithoutValues',
              'inactiveValues',
            ]),
            documentation: stringRule(),
            authObjectFieldValues: authorizationFieldValuesRule,
          }),
        ),
      },
    },
  }),
};

interface ValidationContext {
  path: string;
}

function invalidAff(context: ValidationContext): never {
  throw new TransactionAffValidationError(context.path);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateObjectRule(
  value: unknown,
  rule: ObjectRule,
  context: ValidationContext,
): void {
  if (!isRecord(value)) invalidAff(context);
  validateObjectFields(value, rule.fields, context);
}

function validateRequiredStringContent(
  value: string,
  rule: StringRule,
  context: ValidationContext,
): void {
  if (rule.required !== true) return;
  if (!value.trim()) invalidAff(context);
}

function codePointLengthBelow(value: string, minimum: number): boolean {
  let length = 0;
  for (const _codePoint of value) {
    length += 1;
    if (length >= minimum) return false;
  }
  return true;
}

function codePointLengthAbove(value: string, maximum: number): boolean {
  let length = 0;
  for (const _codePoint of value) {
    length += 1;
    if (length > maximum) return true;
  }
  return false;
}

function validateStringLength(
  value: string,
  rule: StringRule,
  context: ValidationContext,
): void {
  if (
    rule.minLength !== undefined &&
    codePointLengthBelow(value, rule.minLength)
  ) {
    invalidAff(context);
  }
  if (
    rule.maxLength !== undefined &&
    codePointLengthAbove(value, rule.maxLength)
  ) {
    invalidAff(context);
  }
}

function validateStringPattern(
  value: string,
  rule: StringRule,
  context: ValidationContext,
): void {
  if (!rule.pattern) return;
  if (!rule.pattern.test(value)) invalidAff(context);
}

function validateStringRule(
  value: unknown,
  rule: StringRule,
  context: ValidationContext,
): void {
  if (typeof value !== 'string') invalidAff(context);
  validateRequiredStringContent(value, rule, context);
  validateStringLength(value, rule, context);
  validateStringPattern(value, rule, context);
}

function validateEnumRule(
  value: unknown,
  rule: EnumRule,
  context: ValidationContext,
): void {
  if (typeof value !== 'string') invalidAff(context);
  if (!rule.values.includes(value)) invalidAff(context);
}

function validateArrayRule(
  value: unknown,
  rule: ArrayRule,
  context: ValidationContext,
): void {
  if (!Array.isArray(value)) invalidAff(context);
  value.forEach((item, index) => {
    validateRule(item, rule.items, { path: `${context.path}[${index}]` });
  });
}

function validateBooleanRule(value: unknown, context: ValidationContext): void {
  if (typeof value !== 'boolean') invalidAff(context);
}

function validateLiteralRule(
  value: unknown,
  rule: LiteralRule,
  context: ValidationContext,
): void {
  if (value !== rule.value) invalidAff(context);
}

function validateRule(
  value: unknown,
  rule: ValidationRule,
  context: ValidationContext,
): void {
  switch (rule.type) {
    case 'object':
      validateObjectRule(value, rule, context);
      return;
    case 'string':
      validateStringRule(value, rule, context);
      return;
    case 'enum':
      validateEnumRule(value, rule, context);
      return;
    case 'boolean':
      validateBooleanRule(value, context);
      return;
    case 'array':
      validateArrayRule(value, rule, context);
      return;
    case 'literal':
      validateLiteralRule(value, rule, context);
  }
}

function validateObjectFields(
  source: Record<string, unknown>,
  fields: Record<string, ValidationRule>,
  context: ValidationContext,
): void {
  for (const [key, rule] of Object.entries(fields)) {
    const value = source[key];
    const fieldContext = {
      path: context.path ? `${context.path}.${key}` : key,
    };
    if (value === undefined) {
      if (rule.required === true) invalidAff(fieldContext);
      continue;
    }
    validateRule(value, rule, fieldContext);
  }
}

/** Validate the transaction AFF envelope before publishing it as typed JSON. */
export function validateTransactionAffV1(value: unknown): TransactionAffV1 {
  if (!isRecord(value)) invalidAff({ path: 'root' });
  validateObjectFields(value, transactionAffShape, { path: '' });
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
