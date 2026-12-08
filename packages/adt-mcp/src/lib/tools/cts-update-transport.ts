/**
 * Tool: cts_update_transport – update a transport request (non-interactive)
 *
 * CLI equivalent: `adt cts tr set <TR> --description ... --target ...`
 *
 * Thin MCP adapter over the shared transport lifecycle update implementation.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTransportUpdate } from './transport-operations';

export function registerCtsUpdateTransportTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'cts_update_transport',
    'Update a transport request (description, target, project). Uses ADT lock/unlock protocol.',
    {
      ...sessionOrConnectionShape,
      transportNumber: z
        .string()
        .describe('Transport number (e.g. TRLK900123)'),
      description: z.string().optional().describe('New transport description'),
      target: z.string().optional().describe('New target system'),
      project: z.string().optional().describe('CTS project name'),
    },
    async (args, extra) => {
      if (
        args.description === undefined &&
        args.target === undefined &&
        args.project === undefined
      ) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: 'At least one of description, target, or project must be provided.',
            },
          ],
        };
      }

      return executeTransportUpdate(
        ctx,
        {
          ...args,
          transport: args.transportNumber,
        },
        extra ?? {},
      );
    },
  );
}
