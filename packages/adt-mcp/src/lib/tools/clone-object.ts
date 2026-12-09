/**
 * Tool: clone_object – copy an ABAP object to a new name.
 *
 * Supported types are exactly PROG, CLAS, and INTF. The tool creates the
 * target shell and copies source through the shared object-clone operation.
 * It does not activate the clone and does not roll back or delete the shell
 * when copying fails.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { resolveClient } from './session-helpers';
import { errorResult, successResult } from './read-operations';
import {
  executeCloneObjectOperation,
  normalizeCloneObjectType,
  unsupportedCloneTypeError,
} from './clone-object-operations';
import { isCloneObjectType } from '@abapify/adt-services';

export function registerCloneObjectTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'clone_object',
    'Copy an ABAP object to a new name. Supported types: PROG, CLAS, INTF. Creates the new object and copies the source code.',
    {
      ...sessionOrConnectionShape,
      sourceObjectName: z
        .string()
        .describe('Name of the source object to copy'),
      sourceObjectType: z
        .string()
        .describe('Object type of the source: PROG, CLAS, or INTF'),
      targetObjectName: z.string().describe('Name for the new (cloned) object'),
      targetDescription: z
        .string()
        .optional()
        .describe(
          'Description for the clone (defaults to source description with "Copy of" prefix)',
        ),
      targetPackage: z.string().optional().describe('Package for the clone'),
      transport: z
        .string()
        .optional()
        .describe('Transport request number for the clone'),
    },
    async (args, extra) => {
      try {
        const normalizedSourceType = normalizeCloneObjectType(
          args.sourceObjectType,
        );
        if (!isCloneObjectType(normalizedSourceType)) {
          return errorResult(unsupportedCloneTypeError(normalizedSourceType));
        }
        const { client } = await resolveClient(ctx, args, extra ?? {});
        const outcome = await executeCloneObjectOperation(client, {
          sourceObjectName: args.sourceObjectName,
          sourceObjectType: args.sourceObjectType,
          targetObjectName: args.targetObjectName,
          ...(args.targetDescription !== undefined
            ? { targetDescription: args.targetDescription }
            : {}),
          ...(args.targetPackage !== undefined
            ? { targetPackage: args.targetPackage }
            : {}),
          ...(args.transport !== undefined
            ? { transport: args.transport }
            : {}),
        });
        if (!outcome.ok) return errorResult(outcome.errorText);
        return successResult(outcome.payload);
      } catch (error) {
        return errorResult(
          `Clone object failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );
}
