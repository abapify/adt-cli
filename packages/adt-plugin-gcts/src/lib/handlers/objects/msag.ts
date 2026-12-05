/**
 * MSAG (message class) handler for gCTS / AFF format.
 *
 * Metadata-only (no source): emits `<name>.msag.json` only
 * (metadata per msag-v1.json schema).
 *
 *   {
 *     formatVersion: "1",
 *     header: { description, originalLanguage },
 *     messages: [{ number?: string, text?: string }]
 *   }
 */

import { createHandler } from '../base';
import { payloadOf } from '../../aff/generic';
import type { MsagAff } from '../../../schemas/generated';

type MsagLike = {
  name: string;
  description?: string;
  originalLanguage?: string;
  masterLanguage?: string;
  language?: string;
  messages?: Array<{ number?: string; text?: string }>;
};

function rowRecord(row: unknown): Record<string, unknown> {
  return row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
}

function assertMatchingLanguage(
  record: Record<string, unknown>,
  originalLanguage: string,
): void {
  const rowLanguage = record.language;
  if (typeof rowLanguage !== 'string' || !originalLanguage) return;
  if (rowLanguage.toUpperCase() === originalLanguage.toUpperCase()) return;
  throw new Error(
    `MSAG message language ${rowLanguage} does not match AFF originalLanguage ${originalLanguage}`,
  );
}

function affMessage(
  row: unknown,
  originalLanguage: string,
): { number?: string; text?: string } {
  const record = rowRecord(row);
  assertMatchingLanguage(record, originalLanguage);
  const result: { number?: string; text?: string } = {};
  if (typeof record.number === 'string') result.number = record.number;
  if (typeof record.text === 'string') result.text = record.text;
  return result;
}

/** AFF carries only number/text; ADT rows may additionally carry language. */
function affMessages(
  rows: unknown,
  originalLanguage: string,
): Array<{ number?: string; text?: string }> {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => affMessage(row, originalLanguage));
}

export const messageClassHandler = createHandler('MSAG', {
  toMetadata(obj: MsagLike): MsagAff {
    const lang = (
      obj.originalLanguage ||
      obj.masterLanguage ||
      obj.language ||
      ''
    ).toLowerCase();
    return {
      formatVersion: '1',
      header: {
        description: (obj as any).description ?? obj.name ?? '',
        originalLanguage: lang,
      },
      messages: affMessages(obj.messages ?? payloadOf(obj)?.messages, lang),
    } as MsagAff;
  },

  fromMetadata: (meta: MsagAff) => ({
    name: '',
    description: meta.header.description,
    language: meta.header.originalLanguage?.toUpperCase(),
    masterLanguage: meta.header.originalLanguage?.toUpperCase(),
    messages: meta.messages,
  }),
});
