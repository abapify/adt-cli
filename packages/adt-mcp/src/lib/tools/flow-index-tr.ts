import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  DEFAULT_FLOW_MCP_DEPENDENCIES,
  runFlowTransportTool,
  type FlowMcpDependencies,
} from './flow-transport-common';

/**
 * Persist a transport's inventory and unresolved-boundary descriptors without
 * materializing any source files into the workspace.
 */
export function registerFlowIndexTrTool(
  server: McpServer,
  ctx: ToolContext,
  overrides: Partial<FlowMcpDependencies> = {},
): void {
  const dependencies = { ...DEFAULT_FLOW_MCP_DEPENDENCIES, ...overrides };
  server.tool(
    'flow_index_tr',
    'Persist a confined workspace transport inventory without materializing source files.',
    {
      ...sessionOrConnectionShape,
      transports: z.array(z.string().trim().min(1)).min(1),
      noteImpactPackages: z
        .array(z.string().trim().min(1))
        .optional()
        .describe(
          'Package prefixes for optional SAP Note where-used impact analysis',
        ),
      workspaceRoot: z
        .string()
        .min(1)
        .describe('Absolute target directory within a server-owned root'),
    },
    {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    (args, extra) =>
      runFlowTransportTool({
        ctx,
        dependencies,
        args,
        extra: extra ?? {},
        options: {
          rootChangedMessage:
            'Workspace root changed between configuration load and indexing.',
          failureCode: 'FLOW_INDEX_FAILED',
          failureMessage: 'Could not index the requested transport inventory.',
          run: (service, input) =>
            service.index({
              ...input,
              ...(args.noteImpactPackages?.length
                ? { noteImpactPackages: args.noteImpactPackages }
                : {}),
            }),
        },
      }),
  );
}
