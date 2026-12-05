/**
 * DOMA (domain) handler for gCTS / AFF format.
 *
 * Projects ADK domain data to the AFF doma-v1.json schema shape:
 *
 *   {
 *     formatVersion: "1",
 *     header: { description, originalLanguage, abapLanguageVersion? },
 *     format: { dataType, length, decimals? } (required),
 *     outputCharacteristics?: { length?, caseSensitive?, conversionRoutine?, ... },
 *     valueTable?: { name }
 *   }
 */

import { AdkDomain } from '@abapify/adk';
import { createHandler } from '../base';
import { affDataType } from './ddic-data-type';
import type { DomaAff } from '../../../schemas/generated';

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : '';
}

interface DomaData {
  content?: DomaContent;
  fixedValues?: unknown;
  language?: unknown;
  masterLanguage?: unknown;
}

interface DomaContent {
  typeInformation?: {
    datatype?: unknown;
    length?: unknown;
    decimals?: unknown;
  };
  outputInformation?: {
    length?: unknown;
    lowercase?: unknown;
    conversionExit?: unknown;
  };
  valueInformation?: {
    valueTableRef?: { name?: unknown };
  };
}

function buildFormat(content: DomaContent | undefined): DomaAff['format'] {
  const info = content?.typeInformation ?? {};
  const format: DomaAff['format'] = {
    dataType: affDataType(info.datatype ?? 'CHAR'),
    length: typeof info.length === 'number' ? info.length : 1,
  };
  if (typeof info.decimals === 'number') format.decimals = info.decimals;
  return format;
}

function outputCharacteristics(
  content: DomaContent | undefined,
): DomaAff['outputCharacteristics'] {
  const info = content?.outputInformation ?? {};
  const result: NonNullable<DomaAff['outputCharacteristics']> = {};
  if (typeof info.length === 'number') result.length = info.length;
  if (typeof info.lowercase === 'boolean') {
    result.caseSensitive = !info.lowercase;
  }
  if (typeof info.conversionExit === 'string') {
    result.conversionRoutine = info.conversionExit as NonNullable<
      DomaAff['outputCharacteristics']
    >['conversionRoutine'];
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function valueTable(content: DomaContent | undefined): DomaAff['valueTable'] {
  const name = content?.valueInformation?.valueTableRef?.name;
  return typeof name === 'string' && name ? { name } : undefined;
}

function fixedValues(data: DomaData): DomaAff['fixedValues'] {
  return Array.isArray(data.fixedValues)
    ? (data.fixedValues as DomaAff['fixedValues'])
    : undefined;
}

function outputInformation(
  characteristics: DomaAff['outputCharacteristics'],
): Record<string, unknown> | undefined {
  if (!characteristics) return undefined;
  return {
    length: characteristics.length,
    lowercase: characteristics.caseSensitive ? false : undefined,
    conversionExit: characteristics.conversionRoutine,
  };
}

export const domainHandler = createHandler(AdkDomain, {
  toMetadata(doma: AdkDomain): DomaAff {
    const data = (doma as any).dataSync as DomaData;
    const content = data.content as DomaContent | undefined;
    const output = outputCharacteristics(content);
    const table = valueTable(content);
    const values = fixedValues(data);
    return {
      formatVersion: '1',
      header: {
        description: (doma as any).description ?? '',
        originalLanguage: text(
          data.language ?? data.masterLanguage,
        ).toLowerCase(),
      },
      format: buildFormat(content),
      ...(output ? { outputCharacteristics: output } : {}),
      ...(table ? { valueTable: table } : {}),
      ...(values ? { fixedValues: values } : {}),
    };
  },

  fromMetadata: (meta: DomaAff) => {
    const content: Record<string, unknown> = {
      typeInformation: {
        datatype: meta.format.dataType,
        length: meta.format.length,
        decimals: meta.format.decimals ?? 0,
      },
    };
    const output = outputInformation(meta.outputCharacteristics);
    if (output) content.outputInformation = output;
    if (meta.valueTable?.name) {
      content.valueInformation = {
        valueTableRef: { name: meta.valueTable.name },
      };
    }
    return {
      name: '',
      description: meta.header.description,
      language: meta.header.originalLanguage?.toUpperCase(),
      masterLanguage: meta.header.originalLanguage?.toUpperCase(),
      content,
      ...(Array.isArray(meta.fixedValues)
        ? { fixedValues: meta.fixedValues }
        : {}),
    } as { name: string } & Record<string, unknown>;
  },
});
