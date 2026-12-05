/**
 * PROG handler for gCTS / AFF format.
 *
 * Projects ADK program data to the AFF prog-v1.json schema shape:
 *
 *   {
 *     formatVersion: "1",
 *     header: { description, originalLanguage, abapLanguageVersion? },
 *     generalInformation: { programType, programStatus, fixPointArithmetic?, ... }
 *   }
 */

import { AdkProgram } from '@abapify/adk';
import { createHandler, primarySource } from '../base';
import type { ProgAff } from '../../../schemas/generated';

/** ADK sourceObjectStatus → AFF programStatus */
type GeneralInformation = NonNullable<ProgAff['generalInformation']>;
type ProgData = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

const STATUS_TO_AFF: Record<string, GeneralInformation['programStatus']> = {
  SAPStandardProduction: 'sapProductionProgram',
  customerProduction: 'customerProductionProgram',
  system: 'systemProgram',
  test: 'testProgram',
};

const STATUS_FROM_AFF: Record<string, string> = Object.fromEntries(
  Object.entries(STATUS_TO_AFF).map(([k, v]) => [v, k]),
);

const BOOLEAN_INFORMATION_KEYS = [
  'fixPointArithmetic',
  'editLocked',
  'startsUsingVariant',
] as const;
const STRING_INFORMATION_KEYS = ['authorizationGroup', 'application'] as const;

function typedEntries(
  data: ProgData,
  keys: readonly string[],
  type: 'boolean' | 'string',
): Array<[string, unknown]> {
  return keys.flatMap((key) =>
    typeof data[key] === type ? [[key, data[key]]] : [],
  );
}

function copyInformationFields(
  data: ProgData,
  target: GeneralInformation,
): void {
  Object.assign(
    target,
    Object.fromEntries([
      ...typedEntries(data, BOOLEAN_INFORMATION_KEYS, 'boolean'),
      ...typedEntries(data, STRING_INFORMATION_KEYS, 'string'),
    ]),
  );
}

function generalInformation(data: ProgData): GeneralInformation {
  const result: GeneralInformation = {
    programType: (data.programType ??
      'executableProgram') as GeneralInformation['programType'],
    programStatus: ((data.affProgramStatus as string) ??
      STATUS_TO_AFF[data.sourceObjectStatus as string] ??
      'systemProgram') as GeneralInformation['programStatus'],
  };
  copyInformationFields(data, result);
  return result;
}

function abapLanguageVersion(data: ProgData) {
  const version = data.abapLanguageVersion;
  return typeof version === 'string' && version !== 'standard'
    ? (version as ProgAff['header']['abapLanguageVersion'])
    : undefined;
}

function logicalDatabase(data: ProgData): ProgAff['logicalDatabase'] {
  const raw = data.logicalDatabase;
  if (!raw || typeof raw !== 'object') return undefined;
  const record = raw as Record<string, unknown>;
  const ref = record.ref as Record<string, unknown> | undefined;
  const name = typeof record.name === 'string' ? record.name : ref?.name;
  if (typeof name !== 'string' || !name) return undefined;
  return {
    name,
    ...(typeof record.selectionScreen === 'string'
      ? { selectionScreen: record.selectionScreen }
      : {}),
  };
}

export const programHandler = createHandler(AdkProgram, {
  toMetadata(prog: AdkProgram): ProgAff {
    const data = (prog as any).dataSync as ProgData;
    const version = abapLanguageVersion(data);
    const database = logicalDatabase(data);
    return {
      formatVersion: '1',
      header: {
        description: (prog as any).description ?? data.description ?? '',
        originalLanguage: text(
          data.language ?? data.masterLanguage,
        ).toLowerCase(),
        ...(version ? { abapLanguageVersion: version } : {}),
      },
      generalInformation: generalInformation(data),
      ...(database ? { logicalDatabase: database } : {}),
    };
  },

  getSource: (prog: AdkProgram) => primarySource(prog),

  fromMetadata: (meta: ProgAff) => {
    const info = meta.generalInformation ?? {};
    const status = info.programStatus
      ? STATUS_FROM_AFF[info.programStatus]
      : undefined;
    return {
      name: '',
      type: 'PROG/P',
      description: meta.header.description,
      language: meta.header.originalLanguage?.toUpperCase(),
      masterLanguage: meta.header.originalLanguage?.toUpperCase(),
      programType: info.programType,
      sourceObjectStatus: status,
      affProgramStatus: info.programStatus,
      fixPointArithmetic: info.fixPointArithmetic,
      editLocked: info.editLocked,
      startsUsingVariant: info.startsUsingVariant,
      authorizationGroup: info.authorizationGroup,
      application: info.application,
      logicalDatabase: meta.logicalDatabase,
      abapLanguageVersion: meta.header.abapLanguageVersion,
    };
  },

  setSources: (prog, sources) => {
    if (sources.main) {
      (prog as unknown as { _pendingSource: string })._pendingSource =
        sources.main;
    }
  },
});
