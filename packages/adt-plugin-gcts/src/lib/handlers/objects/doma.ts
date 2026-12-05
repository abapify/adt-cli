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
  fixedValueIntervals?: unknown;
  fixedValueAppends?: unknown;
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
    fixValues?: { fixValue?: unknown };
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

function rowArray(value: unknown): Record<string, unknown>[] {
  const rows = Array.isArray(value) ? value : value ? [value] : [];
  return rows.filter(
    (row): row is Record<string, unknown> =>
      row !== null && typeof row === 'object',
  );
}

function fixedValueRows(data: DomaData): Record<string, unknown>[] {
  return rowArray(data.content?.valueInformation?.fixValues?.fixValue);
}

function fixedValues(data: DomaData): DomaAff['fixedValues'] {
  if (Array.isArray(data.fixedValues)) {
    return data.fixedValues as DomaAff['fixedValues'];
  }
  const rows = fixedValueRows(data).flatMap((row) => {
    if (typeof row.low !== 'string' || text(row.high)) return [];
    return [
      {
        fixedValue: row.low,
        ...(typeof row.text === 'string' ? { description: row.text } : {}),
      },
    ];
  });
  return rows.length > 0 ? (rows as DomaAff['fixedValues']) : undefined;
}

function fixedValueIntervals(data: DomaData): DomaAff['fixedValueIntervals'] {
  if (Array.isArray(data.fixedValueIntervals)) {
    return data.fixedValueIntervals as DomaAff['fixedValueIntervals'];
  }
  const rows = fixedValueRows(data).flatMap((row) => {
    if (typeof row.low !== 'string' || typeof row.high !== 'string') return [];
    if (!row.high) return [];
    return [
      {
        lowLimit: row.low,
        highLimit: row.high,
        ...(typeof row.text === 'string' ? { description: row.text } : {}),
      },
    ];
  });
  return rows.length > 0 ? (rows as DomaAff['fixedValueIntervals']) : undefined;
}

function fixedValueAppends(data: DomaData): DomaAff['fixedValueAppends'] {
  return Array.isArray(data.fixedValueAppends)
    ? (data.fixedValueAppends as DomaAff['fixedValueAppends'])
    : undefined;
}

function outputInformation(
  characteristics: DomaAff['outputCharacteristics'],
): Record<string, unknown> | undefined {
  if (!characteristics) return undefined;
  return {
    length: characteristics.length,
    lowercase:
      typeof characteristics.caseSensitive === 'boolean'
        ? !characteristics.caseSensitive
        : undefined,
    conversionExit: characteristics.conversionRoutine,
  };
}

function fixedValueProjections(meta: DomaAff): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (Array.isArray(meta.fixedValues)) result.fixedValues = meta.fixedValues;
  if (Array.isArray(meta.fixedValueIntervals)) {
    result.fixedValueIntervals = meta.fixedValueIntervals;
  }
  if (Array.isArray(meta.fixedValueAppends)) {
    result.fixedValueAppends = meta.fixedValueAppends;
  }
  return result;
}

export const domainHandler = createHandler(AdkDomain, {
  toMetadata(doma: AdkDomain): DomaAff {
    const data = (doma as any).dataSync as DomaData;
    const content = data.content as DomaContent | undefined;
    const output = outputCharacteristics(content);
    const table = valueTable(content);
    const values = fixedValues(data);
    const intervals = fixedValueIntervals(data);
    const appends = fixedValueAppends(data);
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
      ...(intervals ? { fixedValueIntervals: intervals } : {}),
      ...(appends ? { fixedValueAppends: appends } : {}),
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
      ...fixedValueProjections(meta),
    } as { name: string } & Record<string, unknown>;
  },
});
