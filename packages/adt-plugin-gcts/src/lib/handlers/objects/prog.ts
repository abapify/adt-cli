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

const STATUS_TO_AFF: Record<string, GeneralInformation['programStatus']> = {
  SAPStandardProduction: 'sapProductionProgram',
  customerProduction: 'customerProductionProgram',
  system: 'systemProgram',
  test: 'testProgram',
};

const STATUS_FROM_AFF: Record<string, string> = Object.fromEntries(
  Object.entries(STATUS_TO_AFF).map(([k, v]) => [v, k]),
);

export const programHandler = createHandler(AdkProgram, {
  toMetadata(prog: AdkProgram): ProgAff {
    const data = (prog as any).dataSync;
    const lang = (data.language ?? data.masterLanguage ?? '').toLowerCase();
    const generalInformation: GeneralInformation = {
      programType: (data.programType ??
        'executableProgram') as GeneralInformation['programType'],
      programStatus: (STATUS_TO_AFF[data.sourceObjectStatus ?? ''] ??
        'systemProgram') as GeneralInformation['programStatus'],
    };
    if (typeof data.fixPointArithmetic === 'boolean') {
      generalInformation.fixPointArithmetic = data.fixPointArithmetic;
    }
    if (typeof data.editLocked === 'boolean') {
      generalInformation.editLocked = data.editLocked;
    }
    if (typeof data.startsUsingVariant === 'boolean') {
      generalInformation.startsUsingVariant = data.startsUsingVariant;
    }
    if (typeof data.authorizationGroup === 'string') {
      generalInformation.authorizationGroup = data.authorizationGroup;
    }
    if (typeof data.application === 'string') {
      generalInformation.application = data.application;
    }
    const logicalDatabase =
      data.logicalDatabase && typeof data.logicalDatabase === 'object'
        ? (data.logicalDatabase as ProgAff['logicalDatabase'])
        : undefined;
    return {
      formatVersion: '1',
      header: {
        description: (prog as any).description ?? data.description ?? '',
        originalLanguage: lang,
        ...(data.abapLanguageVersion && data.abapLanguageVersion !== 'standard'
          ? {
              abapLanguageVersion:
                data.abapLanguageVersion as ProgAff['header']['abapLanguageVersion'],
            }
          : {}),
      },
      generalInformation,
      ...(logicalDatabase ? { logicalDatabase } : {}),
    };
  },

  getSource: (prog: AdkProgram) => primarySource(prog),

  fromMetadata: (meta: ProgAff) => ({
    name: '',
    type: 'PROG/P',
    description: meta.header.description,
    language: meta.header.originalLanguage?.toUpperCase(),
    masterLanguage: meta.header.originalLanguage?.toUpperCase(),
    programType: meta.generalInformation?.programType,
    sourceObjectStatus: meta.generalInformation?.programStatus
      ? STATUS_FROM_AFF[meta.generalInformation.programStatus]
      : undefined,
    fixPointArithmetic: meta.generalInformation?.fixPointArithmetic,
    editLocked: meta.generalInformation?.editLocked,
    startsUsingVariant: meta.generalInformation?.startsUsingVariant,
    authorizationGroup: meta.generalInformation?.authorizationGroup,
    application: meta.generalInformation?.application,
    logicalDatabase: meta.logicalDatabase,
    abapLanguageVersion: meta.header.abapLanguageVersion,
  }),

  setSources: (prog, sources) => {
    if (sources.main) {
      (prog as unknown as { _pendingSource: string })._pendingSource =
        sources.main;
    }
  },
});
