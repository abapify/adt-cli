/**
 * Tool: activate_package – batch-activate all inactive objects in a package
 *
 * 1. Lists inactive objects in the package via GET /sap/bc/adt/activation/inactive_objects
 * 2. Activates them all in a single batch POST to /sap/bc/adt/activation
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executePackageActivation } from './activation-operations';

export function registerActivatePackageTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'activate_package',
    'Batch-activate all inactive objects in a package. Returns the count and list of activated objects.',
    {
      ...sessionOrConnectionShape,
      packageName: z.string().describe('ABAP package name (e.g. ZPACKAGE)'),
    },
    async (args, extra) => executePackageActivation(ctx, args, extra ?? {}),
  );
}
