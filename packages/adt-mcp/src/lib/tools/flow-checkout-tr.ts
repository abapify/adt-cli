import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  AdtFlowError,
  createFlowCheckoutReport,
  createFlowPartialReport,
  type FlowCheckoutReport,
  type FlowCheckoutResult,
  type FlowPartialReport,
} from '@abapify/adt-flow';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  DEFAULT_FLOW_MCP_DEPENDENCIES,
  runFlowTransportTool,
  type FlowMcpDependencies,
} from './flow-transport-common';

export { type FlowMcpDependencies } from './flow-transport-common';

export function registerFlowCheckoutTrTool(
  server: McpServer,
  ctx: ToolContext,
  overrides: Partial<FlowMcpDependencies> = {},
): void {
  const dependencies = { ...DEFAULT_FLOW_MCP_DEPENDENCIES, ...overrides };
  server.tool(
    'flow_checkout_tr',
    'Reconcile a confined workspace to the exact base or head source boundary of one or more transports.',
    {
      ...sessionOrConnectionShape,
      transports: z.array(z.string().trim().min(1)).min(1),
      base: z.boolean().optional(),
      partial: z
        .boolean()
        .optional()
        .describe(
          'Materialize only objects with exact source-history boundaries',
        ),
      partialReport: z
        .boolean()
        .optional()
        .describe(
          'Include the versioned partial omission report in the response; requires partial=true',
        ),
      report: z
        .boolean()
        .optional()
        .describe(
          'Include versioned inventory and materialization evidence in the response',
        ),
      indexOnInexact: z
        .boolean()
        .optional()
        .describe(
          'Persist source-free inventory when an exact source boundary is unavailable',
        ),
      noteImpactPackages: z
        .array(z.string().trim().min(1))
        .optional()
        .describe(
          'Package prefixes for optional SAP Note where-used impact analysis',
        ),
      verifyInventory: z
        .boolean()
        .optional()
        .describe(
          'Recompute transport inventory instead of reusing an exact-head index',
        ),
      workspaceRoot: z
        .string()
        .min(1)
        .describe('Absolute target directory within a server-owned root'),
    },
    {
      readOnlyHint: false,
      destructiveHint: true,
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
            'Workspace root changed between configuration load and checkout.',
          failureCode: 'FLOW_CHECKOUT_FAILED',
          failureMessage:
            'Could not materialize the requested transport boundary.',
          run: async (service, input) => {
            if (args.partialReport === true && args.partial !== true) {
              throw new AdtFlowError(
                'invalid_input',
                'partialReport requires the explicit partial=true opt-in.',
              );
            }
            const result = await service.checkout({
              ...input,
              mode: args.base ? 'base' : 'head',
              ...(args.partial === true ? { partial: true } : {}),
              ...(args.indexOnInexact === true ? { indexOnInexact: true } : {}),
              ...(args.noteImpactPackages?.length
                ? { noteImpactPackages: args.noteImpactPackages }
                : {}),
              ...(args.verifyInventory === true || args.report === true
                ? { verifyInventory: true }
                : {}),
            });
            const enriched: FlowCheckoutResult & {
              partialReport?: FlowPartialReport;
              report?: FlowCheckoutReport;
            } = {
              ...result,
              ...(args.partialReport === true
                ? { partialReport: createFlowPartialReport(result) }
                : {}),
              ...(args.report === true
                ? { report: createFlowCheckoutReport(result) }
                : {}),
            };
            return enriched;
          },
        },
      }),
  );
}
