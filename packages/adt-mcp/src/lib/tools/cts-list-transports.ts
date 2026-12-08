/**
 * Tool: cts_list_transports – list transport requests
 *
 * CLI equivalent: `adt cts tr list`
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTransportList } from './transport-operations';

export function registerCtsListTransportsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'cts_list_transports',
    'List transport requests from the CTS',
    {
      ...sessionOrConnectionShape,
      maxResults: z
        .number()
        .optional()
        .describe('Maximum number of results (default: 50)'),
    },
    async (args, extra) => executeTransportList(ctx, args, extra ?? {}),
  );
}
