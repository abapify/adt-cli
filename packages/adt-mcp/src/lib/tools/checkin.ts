/**
 * Tool: checkin — push a local abapGit/gCTS directory into SAP.
 *
 * Thin adapter over the shared checkin operation helper. Mirrors the
 * `adt checkin` CLI command and delegates business logic to CheckinService.
 */
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeCheckinOperation } from './checkin-operations';

export function registerCheckinTool(server: McpServer, ctx: ToolContext): void {
  server.tool(
    'checkin',
    'Push a local abapGit/gCTS-formatted directory into SAP (inverse of `import_package`). Mirrors `adt checkin`.',
    {
      ...sessionOrConnectionShape,
      sourceDir: z
        .string()
        .describe('Local directory containing serialised files'),
      format: z
        .string()
        .optional()
        .describe("Format id — e.g. 'abapgit' (default) or 'gcts'"),
      rootPackage: z
        .string()
        .optional()
        .describe('Target root SAP package (required for PREFIX folder logic)'),
      transport: z
        .string()
        .optional()
        .describe('Transport request (e.g. DEVK900001)'),
      objectTypes: z
        .array(z.string())
        .optional()
        .describe('Filter to these ABAP types (e.g. ["CLAS","INTF"])'),
      dryRun: z
        .boolean()
        .optional()
        .describe('If true, build the plan but do not modify SAP'),
      activate: z
        .boolean()
        .optional()
        .describe('Activate saved objects after apply (default true)'),
      unlock: z
        .boolean()
        .optional()
        .describe(
          'Release objects only when this CLI previously persisted their lock handles',
        ),
      abapLanguageVersion: z
        .string()
        .optional()
        .describe("ABAP language version — e.g. '5' for Cloud"),
    },
    async (args, extra) => executeCheckinOperation(ctx, args, extra ?? {}),
  );
}
