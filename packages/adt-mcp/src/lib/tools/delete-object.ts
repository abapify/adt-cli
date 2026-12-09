/**
 * Tool: delete_object – delete an ABAP object
 *
 * Deletes an ABAP object using the appropriate typed CRUD contract.
 * Supports the same types as create_object: PROG, CLAS, INTF, FUGR, DEVC.
 *
 * For other object types, falls back to resolving the URI and using
 * a direct DELETE request.
 *
 * Thin adapter over the shared deletion operation in
 * `object-deletion-operations.ts` (typed/direct DELETE mechanics live in
 * `@abapify/adt-services`); output shape and error compatibility are
 * unchanged. The legacy `initializeAdk(client)` process-global mutation was
 * an unused side effect — the delete path never consults ADK — and is
 * intentionally removed; typed/direct DELETE behavior is unchanged.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { resolveClient } from './session-helpers';
import { executeDeleteObjectOperation } from './object-deletion-operations';

export function registerDeleteObjectTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'delete_object',
    'Delete an ABAP object. Supports PROG, INCL, CLAS, INTF, FUGR, DEVC, DOMA, DTEL, TABL, STRUCT, DDLS, DCLS, BDEF, SRVD, SRVB and falls back to direct URI deletion for other types.',
    {
      ...sessionOrConnectionShape,
      objectName: z.string().describe('Name of the ABAP object to delete'),
      objectType: z
        .string()
        .optional()
        .describe('Object type (e.g. CLAS, PROG, INTF, FUGR, DEVC)'),
      transport: z
        .string()
        .optional()
        .describe(
          'Transport request number (required for transportable objects)',
        ),
    },
    async (args, extra) => {
      try {
        const { client } = await resolveClient(ctx, args, extra ?? {});

        const outcome = await executeDeleteObjectOperation(client, {
          objectName: args.objectName,
          ...(args.objectType !== undefined
            ? { objectType: args.objectType }
            : {}),
          ...(args.transport !== undefined
            ? { transport: args.transport }
            : {}),
        });

        if (!outcome.ok) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: `Object '${outcome.objectName}' not found`,
              },
            ],
          };
        }

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(outcome.payload, null, 2),
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: `Delete object failed: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
        };
      }
    },
  );
}
