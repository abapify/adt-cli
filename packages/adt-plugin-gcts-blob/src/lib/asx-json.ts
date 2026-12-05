/**
 * Evidence-backed reader for gCTS database-blob `.asx.json` table envelopes.
 *
 * Observed object blobs carry `{ table, data: [...] }` entries, while
 * `.gctsmetadata/nametabs` files carry `{ table, nametab: [...] }` entries
 * and may also carry `properties`. This module validates that envelope and
 * intentionally leaves all table names and row fields as unknown JSON data.
 */

import { z } from 'zod';

export type GctsAsxRow = Record<string, unknown>;

const isRow = (value: unknown): value is GctsAsxRow => {
  if (typeof value !== 'object') return false;
  if (value === null) return false;
  if (Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null) return true;
  return prototype === Object.prototype;
};

const rowSchema = z.custom<GctsAsxRow>(isRow, 'Expected a JSON object row.');

const tableEntrySchema = z
  .object({
    table: z
      .string()
      .min(1)
      .refine((value) => value.trim().length > 0, {
        message: 'Table name must not be empty or whitespace.',
      }),
    data: z.array(rowSchema).optional(),
    nametab: z.array(rowSchema).optional(),
    properties: z.array(rowSchema).optional(),
  })
  .catchall(z.unknown())
  .superRefine((value, ctx) => {
    if (value.data === undefined && value.nametab === undefined) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Expected at least one row payload array: "data" or "nametab".',
        path: ['data'],
      });
    }
  });

export const gctsAsxEnvelopeSchema = z.array(tableEntrySchema);

interface GctsAsxTableEntryBase {
  table: string;
  properties?: GctsAsxRow[];
  [key: string]: unknown;
}

/**
 * Validated table-entry contract. Zod expresses the required `data`/`nametab`
 * alternative as a runtime refinement; this union exposes the same invariant
 * to TypeScript consumers.
 */
export type GctsAsxTableEntry = GctsAsxTableEntryBase &
  (
    | { data: GctsAsxRow[]; nametab?: GctsAsxRow[] }
    | { nametab: GctsAsxRow[]; data?: GctsAsxRow[] }
  );
export type GctsAsxEnvelope = GctsAsxTableEntry[];

export type GctsAsxParseErrorCode =
  'GCTS_ASX_INVALID_JSON' | 'GCTS_ASX_INVALID_ENVELOPE';

export class GctsAsxParseError extends Error {
  override readonly name = 'GctsAsxParseError';

  constructor(
    readonly code: GctsAsxParseErrorCode,
    message: string,
    readonly issues: readonly string[] = [],
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
    return `${path}: ${issue.message}`;
  });
}

/**
 * Parse gCTS `.asx.json` content as a table envelope.
 *
 * The parser is intentionally fail-closed for malformed input and envelope
 * shape errors. It is permissive inside valid rows: unknown tables and
 * unknown row/envelope fields are preserved rather than dropped.
 */
export function parseGctsAsxJson(text: string): GctsAsxEnvelope {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new GctsAsxParseError(
      'GCTS_ASX_INVALID_JSON',
      `Invalid gCTS .asx.json: malformed JSON (${error instanceof Error ? error.message : String(error)}).`,
      [],
      { cause: error },
    );
  }

  if (!Array.isArray(json)) {
    throw new GctsAsxParseError(
      'GCTS_ASX_INVALID_ENVELOPE',
      'Invalid gCTS .asx.json: top-level JSON value must be an array of table entries.',
      ['<root>: Top-level JSON value must be an array of table entries.'],
    );
  }

  const result = gctsAsxEnvelopeSchema.safeParse(json);
  if (!result.success) {
    const issues = formatZodIssues(result.error);
    throw new GctsAsxParseError(
      'GCTS_ASX_INVALID_ENVELOPE',
      `Invalid gCTS .asx.json table envelope: ${issues.join('; ')}`,
      issues,
    );
  }

  return result.data as GctsAsxEnvelope;
}
