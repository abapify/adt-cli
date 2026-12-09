/**
 * Shared STRUST certificate/PSE read operation implementations.
 *
 * Fine-grained certificate tools and the explicit typed sap_admin facade
 * actions are thin adapters over these functions. Keeping endpoint selection,
 * success serialization, and compatibility error prefixes here prevents
 * semantic drift between the two MCP surfaces.
 */

import type { ToolContext } from '../types';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function executeListPsesRead(
  ctx: ToolContext,
  args: LegacyConnectionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const result = await client.adt.system.security.pses.list();
    return successResult(result);
  } catch (error) {
    return errorResult(`list_pses failed: ${errorMessage(error)}`);
  }
}

export interface CertificateListInput extends LegacyConnectionArgs {
  context: string;
  applic: string;
}

export async function executeListCertificatesRead(
  ctx: ToolContext,
  args: CertificateListInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const result = await client.adt.system.security.pses.listCertificates(
      args.context,
      args.applic,
    );
    return successResult(result);
  } catch (error) {
    return errorResult(`list_certs failed: ${errorMessage(error)}`);
  }
}
