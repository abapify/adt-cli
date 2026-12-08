import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeLintOperation } from './quality-operations';

export function registerLintAbapTool(
  server: McpServer,
  _ctx: ToolContext,
): void {
  server.tool(
    'lint_abap',
    'Run local ABAP lint checks using @abaplint/core. Supports lint, lint_and_fix, and list_rules.',
    {
      ...sessionOrConnectionShape,
      action: z.enum(['lint', 'lint_and_fix', 'list_rules']).default('lint'),
      source: z.string().optional().describe('ABAP source code to lint'),
      objectName: z
        .string()
        .optional()
        .describe('Optional object name used for issue filename context'),
      lintPreset: z
        .enum(['btp', 'onpremise'])
        .optional()
        .describe('Lint preset to apply (defaults to onpremise)'),
      ruleOverrides: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Optional per-rule override config passed to abaplint'),
    },
    (args) => executeLintOperation(args),
  );
}
