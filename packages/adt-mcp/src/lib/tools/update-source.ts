/**
 * Tool: update_source – write ABAP source code for an object
 *
 * CLI equivalent: `adt source put <objectName>`
 *
 * The behavior implementation lives in `source-write-operations.ts` and is
 * shared with the canonical `sap_write` facade.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeSourceWrite } from './source-write-operations';

export function registerUpdateSourceTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'update_source',
    'Write new ABAP source code to an existing object (acquires lock, PUTs source, releases lock)',
    {
      ...sessionOrConnectionShape,
      objectName: z.string().describe('ABAP object name'),
      objectType: z
        .string()
        .optional()
        .describe('Object type (e.g. PROG, CLAS, INTF)'),
      action: z
        .enum(['update', 'editMethod'])
        .optional()
        .default('update')
        .describe(
          'Write mode: update writes full source; editMethod replaces one method body inside a class',
        ),
      methodName: z
        .string()
        .optional()
        .describe('Method name to replace when action=editMethod'),
      sourceCode: z.string().describe('New ABAP source code'),
      lintBeforeWrite: z
        .boolean()
        .optional()
        .default(false)
        .describe(
          'When true, run local abaplint pre-check and block write on parser/cloud violations',
        ),
      lintPreset: z
        .enum(['btp', 'onpremise'])
        .optional()
        .describe(
          'Lint preset for lintBeforeWrite gate (btp enables cloud_types checking)',
        ),
      transport: z
        .string()
        .optional()
        .describe(
          'Transport request number (required for transportable objects)',
        ),
    },
    async (args, extra) =>
      executeSourceWrite(
        ctx,
        {
          ...args,
          action: args.action ?? 'update',
          lintBeforeWrite: args.lintBeforeWrite ?? false,
        },
        extra ?? {},
      ),
  );
}
