/**
 * Tools: get_callers_of + get_callees_of – call hierarchy navigation
 *
 * Behavior is implemented once in `navigation-operations.ts` and shared with
 * the canonical navigation facade.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  executeCallHierarchy,
  type CallHierarchyOperationConfig,
} from './navigation-operations';

const callHierarchyShape = {
  ...sessionOrConnectionShape,
  objectName: z
    .string()
    .describe('Name of the ABAP object (class, function group, program)'),
  objectType: z
    .string()
    .optional()
    .describe('Object type (e.g. CLAS, FUGR, PROG)'),
  objectUri: z.never().optional(),
  maxResults: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('Maximum number of results (positive integer, default: 50)'),
};

type CallHierarchyToolConfig = CallHierarchyOperationConfig & {
  toolDescription: string;
  toolName: 'get_callers_of' | 'get_callees_of';
};

function registerCallHierarchyTool(
  server: McpServer,
  ctx: ToolContext,
  config: CallHierarchyToolConfig,
): void {
  server.tool(
    config.toolName,
    config.toolDescription,
    callHierarchyShape,
    async (args, extra) =>
      executeCallHierarchy(ctx, args, extra ?? {}, {
        endpoint: config.endpoint,
        failureLabel: config.failureLabel,
        resultKey: config.resultKey,
      }),
  );
}

export function registerGetCallersOfTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  registerCallHierarchyTool(server, ctx, {
    toolName: 'get_callers_of',
    toolDescription:
      'Find all callers (upward call hierarchy) of an ABAP method, function module, or subroutine',
    endpoint: 'callers',
    resultKey: 'callers',
    failureLabel: 'Get callers failed',
  });
}

export function registerGetCalleesOfTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  registerCallHierarchyTool(server, ctx, {
    toolName: 'get_callees_of',
    toolDescription:
      'Find all callees (downward call hierarchy) of an ABAP method, function module, or subroutine',
    endpoint: 'callees',
    resultKey: 'callees',
    failureLabel: 'Get callees failed',
  });
}
