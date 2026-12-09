/**
 * MCP tool: `get_flp_tile` — fetch a single FLP tile (CHIP) by ID.
 *
 * Thin compatibility adapter over the shared FLP operation implementation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeGetFlpTileRead } from './flp-operations';

export function registerGetFlpTileTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'get_flp_tile',
    'Get a single Fiori Launchpad tile (CHIP) by its full CHIP ID',
    {
      ...sessionOrConnectionShape,
      tileId: z
        .string()
        .describe('CHIP ID, e.g. X-SAP-UI2-CHIP:/UI2/STATIC_APPLAUNCHER'),
    },
    async (args, extra) => executeGetFlpTileRead(ctx, args, extra ?? {}),
  );
}
