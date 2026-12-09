/**
 * MCP tool: `list_flp_tiles` — list Fiori Launchpad tiles (CHIPs).
 *
 * Optional `catalogId` restricts the listing to tiles bound to a specific
 * catalog. This remains a thin compatibility adapter over the shared FLP
 * operation implementation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeListFlpTilesRead } from './flp-operations';

export function registerListFlpTilesTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'list_flp_tiles',
    'List Fiori Launchpad tiles (CHIPs). Optional catalogId filter.',
    {
      ...sessionOrConnectionShape,
      catalogId: z
        .string()
        .optional()
        .describe('Restrict to tiles of a specific catalog'),
    },
    async (args, extra) => executeListFlpTilesRead(ctx, args, extra ?? {}),
  );
}
