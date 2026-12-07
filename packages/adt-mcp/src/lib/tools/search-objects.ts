/**
 * Tool: search_objects – search ABAP objects in the repository
 *
 * Thin registration adapter over the shared object-search operation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeObjectSearch } from './read-operations';

export const objectSearchInputShape = {
  query: z.string().describe('Search query (supports wildcards like *)'),
  maxResults: z
    .number()
    .optional()
    .describe('Maximum number of results (default: 50)'),
};

export function registerSearchObjectsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'search_objects',
    'Search for ABAP objects in the repository (supports wildcards)',
    {
      ...sessionOrConnectionShape,
      ...objectSearchInputShape,
    },
    async (args, extra) => executeObjectSearch(ctx, args, extra ?? {}),
  );
}
