/**
 * Tool: find_references – find all usages (where-used) of an ABAP symbol
 *
 * Delegates to the shared typed `UsageReferencesService` on
 * `@abapify/adt-client`, which runs the real SAP ADT where-used protocol
 * (2-step POST):
 *
 *   1. POST /repository/informationsystem/usageReferences/scope
 *   2. POST /repository/informationsystem/usageReferences
 *
 * The earlier GET /usages endpoint used by this tool does not exist on
 * real SAP systems (verified on TRL BTP trial, 2025-11). See
 * `@abapify/adt-contracts/adt/repository/informationsystem/usagereferences`
 * for the full protocol reference.
 *
 * Response parsing lives in the shared service; we extract the most useful
 * fields (object name/type/uri/package) and return them as JSON so the
 * MCP client gets structured data without depending on an XSD schema for
 * the usagereferences namespace.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { resolveClient } from './session-helpers';
import { resolveObjectUri } from './utils';

interface Reference {
  isResult?: string;
  usageInformation?: string;
  name?: string;
  type?: string;
  responsible?: string;
  packageName?: string;
}

export function registerFindReferencesTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'find_references',
    'Find all usages (where-used) of an ABAP object or symbol. Uses the 2-step POST /usageReferences protocol.',
    {
      ...sessionOrConnectionShape,
      objectName: z
        .string()
        .describe('Name of the ABAP object to find references for'),
      objectType: z
        .string()
        .optional()
        .describe('Object type (e.g. CLAS, PROG, DTEL, TABL)'),
      objectUri: z.never().optional(),
      maxResults: z
        .number()
        .optional()
        .describe('Maximum number of results (default: 100)'),
    },
    async (args, extra) => {
      try {
        const { client } = await resolveClient(ctx, args, extra ?? {});
        const rawMax = args.maxResults;
        const maxResults =
          typeof rawMax === 'number' && Number.isInteger(rawMax) && rawMax >= 0
            ? rawMax
            : 100;

        const objectUri = await resolveObjectUri(
          client,
          args.objectName,
          args.objectType,
        );
        if (!objectUri) {
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: `Object '${args.objectName}' not found`,
              },
            ],
          };
        }

        const result = await client.services.usageReferences.findReferences({
          uri: objectUri,
          maxResults,
        });

        // Map into the exact historical MCP shape (undefined keys omitted in
        // JSON output exactly as before).
        const results: Reference[] = result.references.map((ref) => ({
          isResult: ref.isResult,
          usageInformation: ref.usageInformation,
          name: ref.name,
          type: ref.type,
          responsible: ref.responsible,
          packageName: ref.packageName,
        }));

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(
                {
                  objectName: args.objectName,
                  objectUri,
                  numberOfResults: result.numberOfResults,
                  description: result.description,
                  results,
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
              text: `Find references failed: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
        };
      }
    },
  );
}
