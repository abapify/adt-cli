/**
 * Tool: get_object_structure – retrieve the structural tree of an ABAP object
 *
 * Thin registration adapter over the shared object-structure read operation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeObjectStructureRead } from './read-operations';

export const objectStructureReadInputShape = {
  objectName: z.string().describe('ABAP object name'),
  objectType: z.string().describe('Object type (e.g. CLAS, PROG, INTF, FUGR)'),
  version: z
    .enum(['active', 'inactive'])
    .optional()
    .describe('Object version to inspect (default: active)'),
};

export function registerGetObjectStructureTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'get_object_structure',
    'Get the structural tree of an ABAP object (includes, methods, attributes, sub-components).',
    {
      ...sessionOrConnectionShape,
      ...objectStructureReadInputShape,
    },
    async (args, extra) => executeObjectStructureRead(ctx, args, extra ?? {}),
  );
}
