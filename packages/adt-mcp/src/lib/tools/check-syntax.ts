/**
 * Tool: check_syntax – run ABAP syntax check on an object
 *
 * CLI equivalent: `adt check <objectName>`
 *
 * Thin adapter over the shared quality operation implementation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeSyntaxCheck } from './quality-operations';

export function registerCheckSyntaxTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'check_syntax',
    'Run ABAP syntax check (checkruns) on an object and return structured messages',
    {
      ...sessionOrConnectionShape,
      objectName: z.string().describe('ABAP object name to check'),
      objectType: z
        .string()
        .optional()
        .describe(
          'Object type hint (e.g. CLAS, PROG). Speeds up URI resolution.',
        ),
      version: z
        .enum(['active', 'inactive', 'new'])
        .optional()
        .default('active')
        .describe(
          'Version to check: active, inactive, or new (default: active)',
        ),
    },
    async (args, extra) => executeSyntaxCheck(ctx, args, extra ?? {}),
  );
}
