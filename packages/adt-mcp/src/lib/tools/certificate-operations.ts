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

export interface CertificateUploadInput extends CertificateListInput {
  pem: string;
}

export async function executeUploadCertificateMutation(
  ctx: ToolContext,
  args: CertificateUploadInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    if (!args.pem.includes('BEGIN CERTIFICATE')) {
      return errorResult(
        'upload_cert failed: pem argument is not a PEM-encoded certificate',
      );
    }
    const { client } = await resolveClient(ctx, args, extra);
    const result = await client.adt.system.security.pses.uploadCertificate(
      args.context,
      args.applic,
      args.pem,
    );
    return successResult(result);
  } catch (error) {
    return errorResult(`upload_cert failed: ${errorMessage(error)}`);
  }
}

export interface CertificateDeleteInput extends CertificateListInput {
  certId: string;
}

export async function executeDeleteCertificateMutation(
  ctx: ToolContext,
  args: CertificateDeleteInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    await client.adt.system.security.pses.deleteCertificate(
      args.context,
      args.applic,
      args.certId,
    );
    return successResult({
      ok: true,
      context: args.context,
      applic: args.applic,
      certId: args.certId,
    });
  } catch (error) {
    return errorResult(`delete_cert failed: ${errorMessage(error)}`);
  }
}
