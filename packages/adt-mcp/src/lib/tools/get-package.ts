/**
 * Tool: get_package – get package metadata and optionally its contained objects
 *
 * Thin registration adapter over the shared package-read operation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executePackageRead } from './read-operations';

export const packageReadInputShape = {
  packageName: z.string().describe('Package name (e.g. ZPACKAGE)'),
  includeObjects: z
    .boolean()
    .optional()
    .describe(
      'If true, also list objects contained in the package (bounded at 1000 returned rows; count is returned rows and objectListing reports completeness evidence).',
    ),
};

export function registerGetPackageTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'get_package',
    'Get metadata for an ABAP package, optionally including a bounded object listing. When objects are included, count means returned rows and objectListing reports truncation/completeness evidence rather than an exact total.',
    {
      ...sessionOrConnectionShape,
      ...packageReadInputShape,
    },
    async (args, extra) => executePackageRead(ctx, args, extra ?? {}),
  );
}
