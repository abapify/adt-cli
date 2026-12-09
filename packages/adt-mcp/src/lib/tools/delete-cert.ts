/**
 * MCP tool: `delete_cert` – remove a certificate from a STRUST PSE.
 *
 * Corresponds to CLI `adt strust delete <context> <applic> <cert-id>`.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeDeleteCertificateMutation } from './certificate-operations';

export function registerDeleteCertTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'delete_cert',
    'Delete a certificate from a STRUST PSE.',
    {
      ...sessionOrConnectionShape,
      context: z.string().describe('PSE context (e.g. SSLC, SSLS)'),
      applic: z.string().describe('PSE application (e.g. DFAULT, ANONYM)'),
      certId: z
        .string()
        .describe(
          'Certificate id (from list_certs, typically a 1-based index)',
        ),
    },
    async (args, extra) =>
      executeDeleteCertificateMutation(ctx, args, extra ?? {}),
  );
}
