/**
 * MCP tool: `upload_cert` – upload a PEM certificate into a STRUST PSE.
 *
 * Corresponds to CLI `adt strust put <context> <applic> <pem-file>`.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeUploadCertificateMutation } from './certificate-operations';

export function registerUploadCertTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'upload_cert',
    'Upload a PEM-encoded X.509 certificate into a STRUST PSE.',
    {
      ...sessionOrConnectionShape,
      context: z.string().describe('PSE context (e.g. SSLC, SSLS)'),
      applic: z.string().describe('PSE application (e.g. DFAULT, ANONYM)'),
      pem: z
        .string()
        .describe(
          'PEM-encoded certificate text (BEGIN/END CERTIFICATE blocks)',
        ),
    },
    async (args, extra) =>
      executeUploadCertificateMutation(ctx, args, extra ?? {}),
  );
}
