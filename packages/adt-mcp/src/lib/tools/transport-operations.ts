/**
 * Shared CTS transport operation implementations.
 *
 * Fine-grained tools and the canonical facade are thin adapters over these
 * functions so both surfaces preserve one behavior implementation.
 */

import type { TransportObjectSelector } from '@abapify/adk';
import type { AdtClient } from '@abapify/adt-client';
import {
  CtsTransportCreateRequestService,
  CtsTransportLifecycleService,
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

type TransportOperation<Input extends LegacyConnectionArgs> = (
  client: AdtClient,
  args: Input,
) => Promise<unknown>;

interface TransportOperationDefinition<Input extends LegacyConnectionArgs> {
  errorPrefix: string;
  execute: TransportOperation<Input>;
}

function defineTransportOperation<Input extends LegacyConnectionArgs>(
  definition: TransportOperationDefinition<Input>,
) {
  return async (
    ctx: ToolContext,
    args: Input,
    extra: ToolExtra,
  ): Promise<TextToolResult> => {
    try {
      const { client } = await resolveClient(ctx, args, extra);
      return successResult(await definition.execute(client, args));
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
  defineTransportOperation<ListTransportsOperationInput>({
    errorPrefix: 'List transports failed',
    execute: async (client, input) => {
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
  defineTransportOperation<InspectCurrentTransportOperationInput>({
    errorPrefix: 'Inspect current transport failed',
    execute: (client, input) =>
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
  defineTransportOperation<InspectTransportOperationInput>({
    errorPrefix: 'Get transport failed',
    execute: (client, input) => client.services.transports.get(input.transport),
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
  defineTransportOperation<TransportObjectsOperationInput>({
    errorPrefix: 'cts_transport_objects failed',
    execute: (client, input) => {
      const allTransportNumbers = [
        input.transport,
        ...(input.alsoTransports ?? []),
      ];
      const selector = transportObjectSelector(input);
      return readCtsTransportObjects(client, allTransportNumbers, selector);
    },
  });

export interface DeleteTransportOperationInput extends LegacyConnectionArgs {
  transport: string;
}

/** Execute the exact behavior shared by `cts_delete_transport` and facade delete. */
export const executeTransportDelete =
  defineTransportOperation<DeleteTransportOperationInput>({
    errorPrefix: 'Delete transport failed',
    execute: (client, input) =>
      new CtsTransportLifecycleService(client).delete({
        transport: input.transport,
      }),
  });

export interface ReleaseTransportOperationInput extends LegacyConnectionArgs {
  transport: string;
  releaseAll?: boolean;
}

/** Execute the exact behavior shared by `cts_release_transport` and facade release. */
export const executeTransportRelease =
  defineTransportOperation<ReleaseTransportOperationInput>({
    errorPrefix: 'Release transport failed',
    execute: (client, input) =>
      new CtsTransportLifecycleService(client).release({
        transport: input.transport,
        releaseAll: input.releaseAll,
      }),
  });

export interface UpdateTransportOperationInput extends LegacyConnectionArgs {
  transport: string;
  description?: string;
  target?: string;
  project?: string;
}

/** Execute the exact behavior shared by `cts_update_transport` and facade update. */
export const executeTransportUpdate =
  defineTransportOperation<UpdateTransportOperationInput>({
    errorPrefix: 'Update transport failed',
    execute: (client, input) =>
      new CtsTransportLifecycleService(client).update({
        transport: input.transport,
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.target !== undefined ? { target: input.target } : {}),
        ...(input.project !== undefined ? { project: input.project } : {}),
      }),
  });

export interface ReassignTransportOperationInput extends LegacyConnectionArgs {
  transport: string;
  newOwner: string;
  recursive?: boolean;
}

/** Execute the exact behavior shared by `cts_reassign_transport` and facade reassign. */
export const executeTransportReassign =
  defineTransportOperation<ReassignTransportOperationInput>({
    errorPrefix: 'Reassign transport failed',
    execute: (client, input) =>
      new CtsTransportLifecycleService(client).reassign({
        transport: input.transport,
        newOwner: input.newOwner,
        recursive: input.recursive,
      }),
  });

export interface CreateTransportTaskOperationInput extends LegacyConnectionArgs {
  transport: string;
  owner: string;
}

/** Execute the exact behavior shared by `cts_create_task` and facade create_task. */
export const executeTransportCreateTask =
  defineTransportOperation<CreateTransportTaskOperationInput>({
    errorPrefix: 'Create transport task failed',
    execute: (client, input) =>
      new CtsTransportLifecycleService(client).createTask({
        transport: input.transport,
        owner: input.owner,
      }),
  });

export interface CreateTransportRequestWithTaskOperationInput extends LegacyConnectionArgs {
  description: string;
  type?: 'K' | 'W';
  target?: string;
  project?: string;
  owner?: string;
}

/** Execute the canonical CLI composite creation behavior through the shared service. */
export const executeTransportCreateRequestWithTask =
  defineTransportOperation<CreateTransportRequestWithTaskOperationInput>({
    errorPrefix: 'Create transport request with task failed',
    execute: (client, input) =>
      new CtsTransportCreateRequestService(client).createRequestWithTask({
        description: input.description,
        ...(input.type ? { type: input.type } : {}),
        ...(input.target ? { target: input.target } : {}),
        ...(input.project ? { project: input.project } : {}),
        ...(input.owner ? { owner: input.owner } : {}),
      }),
  });

export interface TransportMetadataOperationInput extends LegacyConnectionArgs {
  transport: string;
}

/** Execute the exact behavior shared by `cts_transport_metadata` and facade metadata. */
export const executeTransportMetadata =
  defineTransportOperation<TransportMetadataOperationInput>({
    errorPrefix: 'Transport metadata failed',
    execute: (client, input) =>
      new CtsTransportMetadataService(client).get(input.transport),
  });
