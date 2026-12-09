/**
 * Tool: sap_disconnect — release the SAP ADT session bound to the
 * current MCP session.
 *
 * Idempotent thin registration adapter over the shared session-control
 * operation in `session-control-operations.ts`.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import {
  executeSessionDisconnect,
  type SessionDisconnectArgs,
} from './session-control-operations';

export function registerSapDisconnectTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_disconnect',
    'Close the SAP ADT session bound to the current MCP session (idempotent).',
    {},
    async (args, extra) =>
      executeSessionDisconnect(ctx, args as SessionDisconnectArgs, extra ?? {}),
  );
}
