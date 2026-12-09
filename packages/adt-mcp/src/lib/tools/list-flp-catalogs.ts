/**
 * MCP tool: `list_flp_catalogs` — list Fiori Launchpad catalogs.
 *
 * Thin compatibility adapter over the shared FLP operation implementation.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeListFlpCatalogsRead } from './flp-operations';

export function registerListFlpCatalogsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'list_flp_catalogs',
    'List Fiori Launchpad catalogs via the Page Builder OData service',
    { ...sessionOrConnectionShape },
    async (args, extra) => executeListFlpCatalogsRead(ctx, args, extra ?? {}),
  );
}
