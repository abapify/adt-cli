/**
 * MCP tool: `list_certs` – list certificates inside a STRUST PSE.
 *
 * Corresponds to CLI `adt strust get <context> <applic>`.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import { executeListCertificatesRead } from './certificate-operations';

export function registerListCertsTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'list_certs',
    'List X.509 certificates installed in a STRUST PSE.',
    {
      ...sessionOrConnectionShape,
      context: z.string().describe('PSE context (e.g. SSLC, SSLS)'),
      applic: z.string().describe('PSE application (e.g. DFAULT, ANONYM)'),
    },
    async (args, extra) => executeListCertificatesRead(ctx, args, extra ?? {}),
  );
}
