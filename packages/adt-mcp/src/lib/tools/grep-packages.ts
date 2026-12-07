/**
 * Tool: grep_packages – regex search across all objects in a package (and subpackages)
 *
 * Thin registration adapter over the shared package-source search operation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executePackageSearch } from './read-operations';

export const packageSearchInputShape = {
  pattern: z.string().describe('Search pattern (regex or literal string)'),
  packageName: z
    .string()
    .describe('ABAP package name to search within (e.g. ZPACKAGE)'),
  includeSubPackages: z
    .boolean()
    .optional()
    .describe('Also search subpackages (default: true)'),
  maxResults: z
    .number()
    .optional()
    .describe('Maximum number of results (default: 50)'),
};

export function registerGrepPackagesTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'grep_packages',
    'Regex search for a pattern across all ABAP source code within a package (and optionally its subpackages)',
    {
      ...sessionOrConnectionShape,
      ...packageSearchInputShape,
    },
    async (args, extra) => executePackageSearch(ctx, args, extra ?? {}),
  );
}
