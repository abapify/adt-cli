/**
 * Tool: get_type_hierarchy – retrieve super/sub-types of an ABAP class or interface
 *
 * Behavior is implemented once in `navigation-operations.ts` and shared with
 * the canonical navigation facade.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTypeHierarchy } from './navigation-operations';

export function registerGetTypeHierarchyTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'get_type_hierarchy',
    'Get the type hierarchy (super/sub-types, implemented interfaces) of an ABAP class or interface.',
    {
      ...sessionOrConnectionShape,
      objectName: z
        .string()
        .describe('Class or interface name (e.g. ZCL_MY_CLASS, ZIF_MY_INTF)'),
      objectType: z
        .enum(['CLAS', 'INTF'])
        .optional()
        .describe(
          'Object type: CLAS (class) or INTF (interface). Auto-detected if omitted.',
        ),
      includeSubTypes: z
        .boolean()
        .optional()
        .describe(
          'Whether to include sub-types (subclasses/implementors) in the result (default: false)',
        ),
    },
    async (args, extra) => executeTypeHierarchy(ctx, args, extra ?? {}),
  );
}
