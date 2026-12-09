/**
 * Tool: sap_connect — establish a SAP ADT session bound to the current
 * MCP session.
 *
 * Thin registration adapter over the shared session-control operation in
 * `session-control-operations.ts`; facade aliases must use the same exact
 * implementation rather than fork lifecycle behavior.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  executeSessionConnect,
  type SessionConnectArgs,
} from './session-control-operations';

export function registerSapConnectTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_connect',
    'Open a SAP ADT session bound to the current MCP session. ' +
      'Subsequent tool calls on the same MCP session may omit connection args.',
    sessionOrConnectionShape,
    async (args, extra) =>
      executeSessionConnect(ctx, args as SessionConnectArgs, extra ?? {}),
  );
}
