/**
 * Tool: get_object – get details about a specific ABAP object
 *
 * Thin registration adapter over the shared object-read operation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeObjectRead } from './read-operations';

export const objectReadInputShape = {
  objectName: z.string().describe('ABAP object name to inspect'),
  objectType: z.string().describe('Object type (e.g. CLAS, PROG, INTF, FUGR)'),
};

export function registerGetObjectTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'get_object',
    'Get details about a specific ABAP object by name',
    {
      ...sessionOrConnectionShape,
      ...objectReadInputShape,
    },
    async (args, extra) => executeObjectRead(ctx, args, extra ?? {}),
  );
}
