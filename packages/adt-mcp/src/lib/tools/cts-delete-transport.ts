/**
 * Tool: cts_delete_transport – delete a transport request
 *
 * CLI equivalent: `adt cts tr delete <transport>`
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTransportDelete } from './transport-operations';

export function registerCtsDeleteTransportTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'cts_delete_transport',
    'Delete a transport request',
    {
      ...sessionOrConnectionShape,
      transport: z
        .string()
        .describe('Transport number to delete (e.g. TRLK900001)'),
    },
    async (args, extra) => executeTransportDelete(ctx, args, extra ?? {}),
  );
}
