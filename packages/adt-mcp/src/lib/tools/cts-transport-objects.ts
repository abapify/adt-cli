/**
 * Tool: cts_transport_objects — list/filter objects in a transport request.
 *
 * CLI equivalent: `adt cts tr objects <transport>`
 *
 * Supports optional filters:
 * - obj_func (e.g. 'D' for deletions)
 * - pgmid    (e.g. 'R3TR')
 * - type     (e.g. 'CLAS,TABL')
 * - alsoTransports (additional TR numbers to merge)
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTransportObjects } from './transport-operations';

export function registerCtsTransportObjectsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'cts_transport_objects',
    'List objects in a transport request with optional obj_func / pgmid / type filters. Mirrors `adt cts tr objects`.',
    {
      ...sessionOrConnectionShape,
      transport: z.string().describe('Transport number (e.g. DEVK900001)'),
      objFunc: z
        .string()
        .optional()
        .describe(
          "Filter by object function code (comma-separated). 'D' = deletions only, '*' = any non-empty.",
        ),
      pgmid: z
        .string()
        .optional()
        .describe(
          "Filter by program ID (comma-separated, e.g. 'R3TR' or 'R3TR,LIMU'). '*' = any non-empty value; omit the filter to include objects with no program ID.",
        ),
      type: z
        .string()
        .optional()
        .describe(
          "Filter by object type (comma-separated, e.g. 'CLAS,TABL'). '*' = any non-empty value; omit the filter to include objects with no type.",
        ),
      alsoTransports: z
        .array(z.string())
        .optional()
        .describe(
          'Additional transport numbers to merge (deduplicated by pgmid/type/name)',
        ),
    },
    async (args, extra) => executeTransportObjects(ctx, args, extra ?? {}),
  );
}
