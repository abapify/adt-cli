import type {
  TransactionAffV1,
  TransactionMetadataPayload,
} from '../../../base/adt';
import type { AdkContext } from '../../../base/context';
import { Transaction } from '../../../base/kinds';
import { AdkMainObjectData } from '../../../base/model';
import { AdkReadOnlyDiscoveryObject } from '../../../base/read-only-discovery-object';
import { registerObjectType } from '../../../base/registry';

function isPresent(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function invalidTransactionMetadata(): never {
  throw new Error(
    'Transaction metadata is invalid or incomplete: identity/type, package, original language, description, and evidence-backed dialog/report program details are required.',
  );
}

function unsupportedTransactionType(type: string): never {
  const error = new Error(
    `Transaction type ${type} is outside the fail-closed dialog/report/parameter snapshot slice.`,
  ) as Error & { code?: string };
  error.code = 'TRANSACTION_TYPE_UNSUPPORTED';
  throw error;
}

/** Normalized parameter-transaction evidence (AFF `parameterTransaction`). */
export interface TransactionParameterData {
  parentTransactionCode: string;
  skipInitialScreen: boolean;
  parameterValues?: Array<{ name: string; value?: string }>;
}

export interface TransactionData extends AdkMainObjectData {
  type: 'TRAN/T';
  /** Present for dialog/report transactions; omitted for parameter transactions. */
  programName?: string;
  /** Present for dialog/report transactions; omitted for parameter transactions. */
  dynproNumber?: string;
  transactionType: 'D' | 'R' | 'P';
  transactionFamily:
    'dialogTransaction' | 'reportTransaction' | 'parameterTransaction';
  parameterTransaction?: TransactionParameterData;
  texts?: Array<{ language?: string; text?: string }>;
}

/** Read-only active-head transaction model backed by blue metadata + AFF JSON. */
export class AdkTransaction extends AdkReadOnlyDiscoveryObject<
  typeof Transaction,
  TransactionData
> {
  readonly kind = Transaction;
  protected readonly objectTypeLabel = 'Transaction';

  constructor(ctx: AdkContext, dataOrName: string | Record<string, unknown>) {
    super(ctx, dataOrName);
  }

  override async load(): Promise<this> {
    const result = await this.ctx.client.services.transactions.getWithSource(
      this.name,
    );
    const payload = result.response.blueSource as TransactionMetadataPayload;
    const source = result.source as TransactionAffV1;
    this.validateEnvelope(payload);
    const data = this.toSnapshotData(payload, source);
    this.setData(data);
    this._name = payload.name;
    this.markObjectUriResolved(result.objectUri);
    return this;
  }

  private validateEnvelope(payload: TransactionMetadataPayload): void {
    if (!payload) invalidTransactionMetadata();
    if (payload.name?.toUpperCase() !== this.name.toUpperCase()) {
      invalidTransactionMetadata();
    }
    if (payload.type !== 'TRAN/T') invalidTransactionMetadata();
    if (!isPresent(payload.packageRef?.name)) invalidTransactionMetadata();
  }

  private toSnapshotData(
    payload: TransactionMetadataPayload,
    source: TransactionAffV1,
  ): TransactionData {
    this.validateAffHeader(source);
    const family = this.supportedFamily(source);
    const details = this.snapshotDetails(source, family);
    return {
      name: payload.name,
      type: 'TRAN/T',
      description: source.header.description,
      language: source.header.originalLanguage,
      masterLanguage: source.header.originalLanguage,
      changedBy: payload.changedBy,
      changedAt: payload.changedAt,
      createdBy: payload.createdBy,
      createdAt: payload.createdAt,
      version: payload.version,
      packageRef: payload.packageRef,
      responsible: payload.responsible,
      abapLanguageVersion:
        source.header.abapLanguageVersion ?? payload.abapLanguageVersion,
      transactionType:
        family === 'dialogTransaction'
          ? 'D'
          : family === 'reportTransaction'
            ? 'R'
            : 'P',
      transactionFamily: family,
      ...(details.programName !== undefined
        ? { programName: details.programName }
        : {}),
      ...(details.dynproNumber !== undefined
        ? { dynproNumber: details.dynproNumber }
        : {}),
      ...(details.parameterTransaction !== undefined
        ? { parameterTransaction: details.parameterTransaction }
        : {}),
      texts: [
        {
          language: source.header.originalLanguage,
          text: source.header.description,
        },
      ],
    };
  }

  private validateAffHeader(source: TransactionAffV1): void {
    if (!source) invalidTransactionMetadata();
    if (source.formatVersion !== '1') invalidTransactionMetadata();
    if (!isPresent(source.header?.description)) invalidTransactionMetadata();
    if (!isPresent(source.header?.originalLanguage)) {
      invalidTransactionMetadata();
    }
  }

  private supportedFamily(
    source: TransactionAffV1,
  ): 'dialogTransaction' | 'reportTransaction' | 'parameterTransaction' {
    const family = source.generalInformation?.transactionType;
    if (
      family === 'dialogTransaction' ||
      family === 'reportTransaction' ||
      family === 'parameterTransaction'
    ) {
      return family;
    }
    if (typeof family === 'string') unsupportedTransactionType(family);
    invalidTransactionMetadata();
  }

  private snapshotDetails(
    source: TransactionAffV1,
    family: 'dialogTransaction' | 'reportTransaction' | 'parameterTransaction',
  ): {
    programName?: string;
    dynproNumber?: string;
    parameterTransaction?: TransactionParameterData;
  } {
    const general = source.generalInformation;
    if (family === 'parameterTransaction') {
      const parameter = general?.parameterTransaction;
      if (!isPresent(parameter?.parParentTransactionCode)) {
        invalidTransactionMetadata();
      }
      return {
        parameterTransaction: {
          parentTransactionCode: parameter.parParentTransactionCode
            .trim()
            .toUpperCase(),
          // SAP AFF v1 defaults skipInitialScreenMode to 'skip' when the
          // optional field is omitted; only an explicit 'show' maps to false.
          skipInitialScreen: parameter.skipInitialScreenMode !== 'show',
          parameterValues: (parameter.parameterValues ?? [])
            .filter((entry) => isPresent(entry.parameterName))
            .map((entry) => ({
              name: entry.parameterName.trim(),
              // Preserve any non-empty value, including whitespace-only
              // strings — only truly absent values stay valueless.
              ...(typeof entry.parameterValue === 'string' &&
              entry.parameterValue.length > 0
                ? { value: entry.parameterValue }
                : {}),
            })),
        },
      };
    }
    const dialog = general?.dialogTransaction;
    const report = general?.reportTransaction;
    const programName =
      family === 'dialogTransaction' ? dialog?.programName : report?.reportName;
    const dynproNumber =
      family === 'dialogTransaction'
        ? dialog?.programDynnr
        : report?.reportDynnr;
    if (
      !isPresent(programName) ||
      !isPresent(dynproNumber) ||
      !/^\d{4}$/.test(dynproNumber)
    ) {
      invalidTransactionMetadata();
    }
    return { programName, dynproNumber };
  }
}

registerObjectType('TRAN', Transaction, AdkTransaction);
