/**
 * Tool: system_info – get SAP system and session information
 *
 * Thin registration adapter over the shared system-info read operation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeSystemInfoRead } from './read-operations';

export const systemInfoReadInputShape = {
  scope: z
    .enum(['session', 'system', 'both'])
    .optional()
    .describe('What to retrieve (default: both)'),
};

export function registerSystemInfoTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'system_info',
    'Get SAP system and/or session information',
    {
      ...sessionOrConnectionShape,
      ...systemInfoReadInputShape,
    },
    async (args, extra) => executeSystemInfoRead(ctx, args, extra ?? {}),
  );
}
