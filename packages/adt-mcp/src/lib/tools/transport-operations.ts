/**
 * Shared CTS transport read operation implementations.
 *
 * Fine-grained tools and the opt-in facade are thin adapters over these
 * functions so both surfaces preserve one behavior implementation.
 */

import type { TransportObjectSelector } from '@abapify/adk';
import type { AdtClient } from '@abapify/adt-client';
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

type TransportRead<Input extends LegacyConnectionArgs> = (
  client: AdtClient,
  args: Input,
) => Promise<unknown>;

interface TransportReadOperationDefinition<Input extends LegacyConnectionArgs> {
  errorPrefix: string;
  read: TransportRead<Input>;
}

function defineTransportReadOperation<Input extends LegacyConnectionArgs>(
  definition: TransportReadOperationDefinition<Input>,
) {
  return async (
    ctx: ToolContext,
    args: Input,
    extra: ToolExtra,
  ): Promise<TextToolResult> => {
    try {
      const { client } = await resolveClient(ctx, args, extra);
      return successResult(await definition.read(client, args));
    } catch (error) {
      return errorResult(
        `${definition.errorPrefix}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
}

export interface ListTransportsOperationInput extends LegacyConnectionArgs {
  maxResults?: number;
}

/** Execute the exact behavior shared by `cts_list_transports` and facade list. */
export const executeTransportList =
  defineTransportReadOperation<ListTransportsOperationInput>({
    errorPrefix: 'List transports failed',
    read: async (client, input) => {
      const transports = await client.services.transports.list();
      const maxResults = input.maxResults ?? 50;
      const display = transports.slice(0, maxResults);
      return { count: transports.length, transports: display };
    },
  });

export interface InspectCurrentTransportOperationInput
  extends LegacyConnectionArgs, CtsInspectCurrentInput {}

/** Execute the shared current-transport composite used by the facade. */
export const executeTransportInspectCurrent =
  defineTransportReadOperation<InspectCurrentTransportOperationInput>({
    errorPrefix: 'Inspect current transport failed',
    read: (client, input) =>
      inspectCurrentCtsTransport(client, {
        owner: input.owner,
        trfunction: input.trfunction,
        status: input.status,
      }),
  });

export interface InspectTransportOperationInput extends LegacyConnectionArgs {
  transport: string;
}

/** Execute the exact behavior shared by `cts_get_transport` and facade inspect. */
export const executeTransportInspect =
  defineTransportReadOperation<InspectTransportOperationInput>({
    errorPrefix: 'Get transport failed',
    read: (client, input) => client.services.transports.get(input.transport),
  });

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
export const executeTransportObjects =
  defineTransportReadOperation<TransportObjectsOperationInput>({
    errorPrefix: 'cts_transport_objects failed',
    read: (client, input) => {
      const allTransportNumbers = [
        input.transport,
        ...(input.alsoTransports ?? []),
      ];
      const selector = transportObjectSelector(input);
      return readCtsTransportObjects(client, allTransportNumbers, selector);
    },
  });

export interface TransportMetadataOperationInput extends LegacyConnectionArgs {
  transport: string;
}

/** Execute the exact behavior shared by `cts_transport_metadata` and facade metadata. */
export const executeTransportMetadata =
  defineTransportReadOperation<TransportMetadataOperationInput>({
    errorPrefix: 'Transport metadata failed',
    read: (client, input) =>
      new CtsTransportMetadataService(client).get(input.transport),
  });
