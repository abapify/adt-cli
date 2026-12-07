/**
 * Tool: grep_objects – regex search within a canonical list of ABAP objects
 *
 * Thin registration adapter over the shared object-source search operation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeObjectSourceSearch } from './read-operations';

export const objectSourceSearchInputShape = {
  pattern: z.string().describe('Search pattern (regex or literal string)'),
  objects: z
    .array(
      z.object({
        objectName: z.string().describe('ABAP object name'),
        objectType: z.string().describe('Object type (e.g. CLAS, PROG)'),
      }),
    )
    .min(1, 'Provide at least one object')
    .describe('Objects to search within (resolved to URIs automatically)'),
  maxResults: z
    .number()
    .optional()
    .describe('Maximum number of results (default: 50)'),
};

export function registerGrepObjectsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'grep_objects',
    'Regex search for a pattern within named ABAP object source code.',
    {
      ...sessionOrConnectionShape,
      pattern: objectSourceSearchInputShape.pattern,
      objectUris: z.never().optional(),
      objects: objectSourceSearchInputShape.objects,
      maxResults: objectSourceSearchInputShape.maxResults,
    },
    async (args, extra) => executeObjectSourceSearch(ctx, args, extra ?? {}),
  );
}
