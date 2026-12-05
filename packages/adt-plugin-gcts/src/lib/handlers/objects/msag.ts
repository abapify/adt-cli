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

/** AFF carries only number/text; ADT rows may additionally carry language. */
function affMessages(
  rows: unknown,
  originalLanguage: string,
): Array<{ number?: string; text?: string }> {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const record =
      row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
    if (
      typeof record.language === 'string' &&
      originalLanguage &&
      record.language.toUpperCase() !== originalLanguage.toUpperCase()
    ) {
      throw new Error(
        `MSAG message language ${record.language} does not match AFF originalLanguage ${originalLanguage}`,
      );
    }
    return {
      ...(typeof record.number === 'string' ? { number: record.number } : {}),
      ...(typeof record.text === 'string' ? { text: record.text } : {}),
    };
  });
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
