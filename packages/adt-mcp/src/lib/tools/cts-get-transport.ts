/**
 * Tool: cts_get_transport – get transport request details
 *
 * CLI equivalent: `adt cts tr get <transport>`
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTransportInspect } from './transport-operations';

export function registerCtsGetTransportTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'cts_get_transport',
    'Get details of a specific transport request',
    {
      ...sessionOrConnectionShape,
      transport: z.string().describe('Transport number (e.g. TRLK900001)'),
    },
    async (args, extra) => executeTransportInspect(ctx, args, extra ?? {}),
  );
}
