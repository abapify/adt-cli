/**
 * Tool: atc_run – run ABAP Test Cockpit checks
 *
 * The public MCP contract takes a canonical target scope. ADT object URIs
 * remain an implementation detail: the tool resolves them only after the
 * trusted destination/session has selected the SAP client.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { atcScopeSchema, executeAtcRunOperation } from './atc-operations';

export function registerAtcRunTool(server: McpServer, ctx: ToolContext): void {
  server.tool(
    'atc_run',
    'Run ABAP Test Cockpit (ATC) checks for a package, transport request, or named objects.',
    {
      ...sessionOrConnectionShape,
      scope: atcScopeSchema.describe(
        'Canonical target scope; never an ADT URI',
      ),
      variant: z.string().trim().min(1).max(256).optional(),
      // Deliberately rejects the deprecated raw URI field rather than silently
      // accepting it. Destination mode preserves this field as `never`.
      objectUri: z.never().optional(),
    },
    async (args, extra) =>
      executeAtcRunOperation(
        ctx,
        {
          ...args,
          scope: args.scope,
          ...(args.variant ? { variant: args.variant } : {}),
        },
        extra ?? {},
      ),
  );
}
