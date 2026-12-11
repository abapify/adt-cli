/**
 * Tool: list_package_objects – list ABAP objects in a package
 *
 * CLI equivalent: `adt get package <name> --objects`
 *
 * Uses the shared bounded quickSearch package-object listing service.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { resolveClient } from './session-helpers';
import { listPackageObjectsBounded } from '@abapify/adt-services';

const DEFAULT_PACKAGE_OBJECTS_LIMIT = 200;

export function registerListPackageObjectsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'list_package_objects',
    'List ABAP objects contained in a package with explicit bounded-listing evidence; count means returned rows, not an exact package total.',
    {
      ...sessionOrConnectionShape,
      packageName: z.string().describe('Package name (e.g. ZPACKAGE)'),
      objectType: z
        .string()
        .optional()
        .describe('Filter by object type (e.g. CLAS, PROG, INTF)'),
      maxResults: z
        .number()
        .int()
        .min(1)
        .max(Number.MAX_SAFE_INTEGER - 1)
        .optional()
        .default(DEFAULT_PACKAGE_OBJECTS_LIMIT)
        .describe(
          'Maximum number of returned objects (default: 200). This is a display limit, not a total-count guarantee.',
        ),
    },
    async (args, extra) => {
      try {
        const { client } = await resolveClient(ctx, args, extra ?? {});

        const listing = await listPackageObjectsBounded(client, {
          packageName: args.packageName,
          objectType: args.objectType,
          maxResults: args.maxResults ?? DEFAULT_PACKAGE_OBJECTS_LIMIT,
        });

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  packageName: args.packageName,
                  ...listing,
                },
                null,
                2,
              ),
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: `List package objects failed: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
        };
      }
    },
  );
}
