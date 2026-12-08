/**
 * Shared CTS transport read operation implementations.
 *
 * Fine-grained tools and the opt-in facade are thin adapters over these
 * functions so both surfaces preserve one behavior implementation.
 */

import type { TransportObjectSelector } from '@abapify/adk';
import {
  CtsTransportMetadataService,
  inspectCurrentCtsTransport,
  readCtsTransportObjects,
  type CtsInspectCurrentInput,
} from '@abapify/adt-services';
import type { ToolContext } from '../types';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';

export interface ListTransportsOperationInput extends LegacyConnectionArgs {
  maxResults?: number;
}

/** Execute the exact behavior shared by `cts_list_transports` and facade list. */
export async function executeTransportList(
  ctx: ToolContext,
  args: ListTransportsOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const transports = await client.services.transports.list();
    const maxResults = args.maxResults ?? 50;
    const display = transports.slice(0, maxResults);

    return successResult({ count: transports.length, transports: display });
  } catch (error) {
    return errorResult(
      `List transports failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface InspectCurrentTransportOperationInput
  extends LegacyConnectionArgs, CtsInspectCurrentInput {}

/** Execute the shared current-transport composite used by the facade. */
export async function executeTransportInspectCurrent(
  ctx: ToolContext,
  args: InspectCurrentTransportOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    return successResult(
      await inspectCurrentCtsTransport(client, {
        owner: args.owner,
        trfunction: args.trfunction,
        status: args.status,
      }),
    );
  } catch (error) {
    return errorResult(
      `Inspect current transport failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface InspectTransportOperationInput extends LegacyConnectionArgs {
  transport: string;
}

/** Execute the exact behavior shared by `cts_get_transport` and facade inspect. */
export async function executeTransportInspect(
  ctx: ToolContext,
  args: InspectTransportOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const transport = await client.services.transports.get(args.transport);
    return successResult(transport);
  } catch (error) {
    return errorResult(
      `Get transport failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface TransportObjectsOperationInput extends LegacyConnectionArgs {
  transport: string;
  objFunc?: string;
  pgmid?: string;
  type?: string;
  alsoTransports?: string[];
}

function commaSelector(
  value: string | undefined,
  uppercase = false,
): string | string[] | undefined {
  if (!value) return undefined;
  const parts = value
    .split(',')
    .map((part) => (uppercase ? part.trim().toUpperCase() : part.trim()))
    .filter(Boolean);
  if (parts.length === 0) return undefined;
  return parts.length === 1 ? parts[0] : parts;
}

function transportObjectSelector(
  args: Pick<TransportObjectsOperationInput, 'objFunc' | 'pgmid' | 'type'>,
): TransportObjectSelector {
  const selector: TransportObjectSelector = {};
  const objFunc = commaSelector(args.objFunc);
  const pgmid = commaSelector(args.pgmid);
  const type = commaSelector(args.type, true);
  if (objFunc !== undefined) selector.objFunc = objFunc;
  if (pgmid !== undefined) selector.pgmid = pgmid;
  if (type !== undefined) selector.type = type;
  return selector;
}

/** Execute the exact behavior shared by `cts_transport_objects` and facade objects. */
export async function executeTransportObjects(
  ctx: ToolContext,
  args: TransportObjectsOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);

    const allTransportNumbers = [
      args.transport,
      ...(args.alsoTransports ?? []),
    ];
    const selector = transportObjectSelector(args);
    return successResult(
      await readCtsTransportObjects(client, allTransportNumbers, selector),
    );
  } catch (error) {
    return errorResult(
      `cts_transport_objects failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface TransportMetadataOperationInput extends LegacyConnectionArgs {
  transport: string;
}

/** Execute the exact behavior shared by `cts_transport_metadata` and facade metadata. */
export async function executeTransportMetadata(
  ctx: ToolContext,
  args: TransportMetadataOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const metadata = await new CtsTransportMetadataService(client).get(
      args.transport,
    );
    return successResult(metadata);
  } catch (error) {
    return errorResult(
      `Transport metadata failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
