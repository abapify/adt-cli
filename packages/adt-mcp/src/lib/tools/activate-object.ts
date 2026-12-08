/**
 * Tool: activate_object – activate one or more ABAP objects
 *
 * CLI equivalent: `adt activate` (from @abapify/adt-export plugin)
 *
 * Posts an adtcore:objectReferences body to the activation endpoint via the
 * typed activation contract. Uses the `adtcore` schema (from adt-contracts) for
 * request serialisation – no manual XML string building.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  activationObjectDescriptor,
  executeObjectActivation,
} from './activation-operations';

export function registerActivateObjectTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'activate_object',
    'Activate one or more ABAP objects. Supply either objectName+objectType for a single object, or the objects array for batch activation.',
    {
      ...sessionOrConnectionShape,
      objectName: z
        .string()
        .min(1)
        .optional()
        .describe('ABAP object name (single-object mode)'),
      objectType: z
        .string()
        .min(1)
        .optional()
        .describe('Object type (e.g. PROG, CLAS, INTF) (single-object mode)'),
      objects: z
        .array(activationObjectDescriptor)
        .optional()
        .describe('Array of objects to activate (batch mode)'),
    },
    async (args, extra) => executeObjectActivation(ctx, args, extra ?? {}),
  );
}
