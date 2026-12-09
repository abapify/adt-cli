/**
 * Tool: discovery – discover available ADT services
 *
 * Thin registration adapter over the shared discovery read operation.
 *
 * CLI equivalent: `adt discovery`
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeDiscoveryRead } from './read-operations';

export function registerDiscoveryTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'discovery',
    'Discover available ADT services on a SAP system',
    {
      ...sessionOrConnectionShape,
      filter: z
        .string()
        .optional()
        .describe('Filter workspaces by title substring'),
    },
    async (args, extra) => executeDiscoveryRead(ctx, args, extra ?? {}),
  );
}
