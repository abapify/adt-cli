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

export const transactionAffV1Schema = {
  _infer: undefined as unknown as TransactionAffV1,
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
