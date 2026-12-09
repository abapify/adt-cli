/**
 * MCP tool: `list_pses` – list SAP STRUST Personal Security Environments.
 *
 * Corresponds to CLI `adt strust list`.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeListPsesRead } from './certificate-operations';

export function registerListPsesTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'list_pses',
    'List SAP STRUST Personal Security Environments (identities).',
    {
      ...sessionOrConnectionShape,
    },
    async (args, extra) => executeListPsesRead(ctx, args, extra ?? {}),
  );
}
