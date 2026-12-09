/**
 * Shared RFC invocation operation implementation.
 *
 * Fine-grained `call_rfc` and the explicit typed sap_admin `rfc` facade action
 * are thin adapters over this function. Keeping endpoint selection, client
 * override semantics, success serialization, and compatibility error shapes
 * here prevents semantic drift between the two MCP surfaces.
 */

import {
  createRfcClient,
  RfcSoapFault,
  RfcTransportUnavailable,
  type RfcParams,
} from '@abapify/adt-rfc';
import type { ToolContext } from '../types';
import {
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';

export interface RfcCallInput extends LegacyConnectionArgs {
  functionModule: string;
  parameters?: Record<string, unknown>;
}

function structuredErrorResult(
  payload: Record<string, unknown>,
): TextToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export async function executeRfcCall(
  ctx: ToolContext,
  args: RfcCallInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client: adtClient } = await resolveClient(ctx, args, extra);
    const rfc = createRfcClient({
      fetch: (url, opts) => adtClient.fetch(url, opts) as Promise<unknown>,
      client: args.client,
    });

    // The compatibility schema historically permits unknown leaf values; the
    // RFC transport owns the same runtime serialization behavior it always has.
    const params = (args.parameters ?? {}) as RfcParams;
    const response = await rfc.call(args.functionModule, params);
    return successResult(response);
  } catch (error) {
    if (error instanceof RfcSoapFault) {
      return structuredErrorResult({
        error: 'SOAP_FAULT',
        faultcode: error.faultcode,
        faultstring: error.faultstring,
      });
    }
    if (error instanceof RfcTransportUnavailable) {
      return structuredErrorResult({
        error: 'TRANSPORT_UNAVAILABLE',
        status: error.status,
        message: error.message,
      });
    }
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: `call_rfc failed: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
}
