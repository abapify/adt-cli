import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeTransportCreateTask } from './transport-operations';

export function registerCtsCreateTaskTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'cts_create_task',
    'Create and verify a modifiable task under an existing transport request.',
    {
      ...sessionOrConnectionShape,
      transport: z.string().describe('Parent transport request number'),
      owner: z.string().describe('SAP user who should own the task'),
    },
    async (args, extra) => executeTransportCreateTask(ctx, args, extra ?? {}),
  );
}
