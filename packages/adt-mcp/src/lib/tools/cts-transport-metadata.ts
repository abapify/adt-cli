import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTransportMetadata } from './transport-operations';

/** Register the typed CTS metadata projection shared with `adt cts tr metadata`. */
export function registerCtsTransportMetadataTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'cts_transport_metadata',
    'Get typed request/task metadata including CTS status, parent, type, and last-change timestamp.',
    {
      ...sessionOrConnectionShape,
      transport: z
        .string()
        .trim()
        .min(1)
        .describe('Transport request or task number'),
    },
    async (args, extra) => executeTransportMetadata(ctx, args, extra ?? {}),
  );
}
