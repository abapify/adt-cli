/**
 * MCP tool: `call_rfc` — invoke a classic RFC function module via
 * SAP's SOAP-over-HTTP wrapper (`/sap/bc/soap/rfc`).
 *
 * CLI equivalent: `adt rfc <FM> --param KEY=VALUE ...`.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeRfcCall } from './rfc-operations';

export function registerCallRfcTool(server: McpServer, ctx: ToolContext): void {
  server.tool(
    'call_rfc',
    'Invoke a classic RFC function module on the SAP system via SOAP-over-HTTP (/sap/bc/soap/rfc). Use this for BAPIs, STFC_CONNECTION, custom RFC FMs, etc.',
    {
      ...sessionOrConnectionShape,
      functionModule: z
        .string()
        .describe(
          'RFC function module name (case-insensitive, e.g. "STFC_CONNECTION")',
        ),
      parameters: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Flat key/value map of RFC parameters. Scalars as strings; structures as objects; tables as arrays of objects.',
        ),
      client: z
        .string()
        .optional()
        .describe('Override sap-client query parameter'),
    },
    async (args, extra) => executeRfcCall(ctx, args, extra ?? {}),
  );
}
