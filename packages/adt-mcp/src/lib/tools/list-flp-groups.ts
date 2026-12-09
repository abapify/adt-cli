/**
 * MCP tool: `list_flp_groups` — list Fiori Launchpad groups / pages.
 *
 * Thin compatibility adapter over the shared FLP operation implementation.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeListFlpGroupsRead } from './flp-operations';

export function registerListFlpGroupsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'list_flp_groups',
    'List Fiori Launchpad groups (Page Builder "Pages") via OData',
    { ...sessionOrConnectionShape },
    async (args, extra) => executeListFlpGroupsRead(ctx, args, extra ?? {}),
  );
}
