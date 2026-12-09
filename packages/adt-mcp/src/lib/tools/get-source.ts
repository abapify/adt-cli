/**
 * Tool: get_source – fetch ABAP source code for an object
 *
 * Thin registration adapter over the shared source-read operation used by
 * the canonical sap_read facade.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeSourceRead } from './read-operations';

const DEFAULT_MAX_SOURCE_BYTES = 1024 * 1024;
const HARD_MAX_SOURCE_BYTES = 2 * 1024 * 1024;

export const sourceOperationInputShape = {
  objectName: z.string().describe('ABAP object name'),
  objectType: z
    .string()
    .optional()
    .describe(
      'Object type (e.g. PROG, CLAS, INTF). Speeds up URI resolution when known.',
    ),
  version: z
    .enum(['active', 'inactive'])
    .optional()
    .default('active')
    .describe(
      'Source version: active (default, last activated) or inactive (unactivated draft).',
    ),
  include: z
    .string()
    .optional()
    .describe(
      'For CLAS: source include such as definitions, implementations, testclasses, macros, localtypes, text_symbols, or main.',
    ),
  method: z
    .string()
    .optional()
    .describe('For CLAS: method name to read, or "*" to list all methods.'),
  grep: z
    .string()
    .optional()
    .describe(
      'Regex pattern; returns only matching source lines with context instead of full source.',
    ),
  maxBytes: z
    .number()
    .int()
    .positive()
    .max(HARD_MAX_SOURCE_BYTES)
    .optional()
    .describe(
      `Maximum UTF-8 response size in bytes (default ${DEFAULT_MAX_SOURCE_BYTES}, hard cap ${HARD_MAX_SOURCE_BYTES}). Oversized source is rejected, never truncated.`,
    ),
  format: z
    .enum(['raw', 'structured'])
    .optional()
    .default('raw')
    .describe(
      'Output format: raw source text, or structured JSON with class includes and method boundaries.',
    ),
};

const sourceToolInputSchema = {
  ...sessionOrConnectionShape,
  ...sourceOperationInputShape,
};

export function registerGetSourceTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'get_source',
    'Fetch ABAP source code for an object (program, class, interface, etc.) with optional version, include, method-level, grep filtering, or structured output.',
    sourceToolInputSchema,
    async (args, extra) => executeSourceRead(ctx, args, extra ?? {}),
  );
}
