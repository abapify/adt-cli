/**
 * Tool: find_references – find all usages (where-used) of an ABAP symbol
 *
 * Delegates to the shared typed `UsageReferencesService` on
 * `@abapify/adt-client`, which runs the real SAP ADT where-used protocol
 * (2-step POST). Response shaping lives in `navigation-operations.ts` and is
 * shared with the canonical navigation facade.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeFindReferences } from './navigation-operations';

export function registerFindReferencesTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'find_references',
    'Find all usages (where-used) of an ABAP object or symbol. Uses the 2-step POST /usageReferences protocol.',
    {
      ...sessionOrConnectionShape,
      objectName: z
        .string()
        .describe('Name of the ABAP object to find references for'),
      objectType: z
        .string()
        .optional()
        .describe('Object type (e.g. CLAS, PROG, DTEL, TABL)'),
      objectUri: z.never().optional(),
      maxResults: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe('Maximum number of results (positive integer, default: 100)'),
    },
    async (args, extra) => executeFindReferences(ctx, args, extra ?? {}),
  );
}
