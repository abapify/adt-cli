/**
 * ABAP repository object deletion via typed ADT contracts.
 *
 * Transport-agnostic service shared by the MCP adapter surfaces
 * (fine-grained `delete_object` and the opt-in `sap_write` facade
 * `delete_object` action). The dispatch preserves the exact pre-extraction
 * fine-grained MCP behavior: typed-contract DELETE for the whitelisted
 * supported types (object name lowercased except DEVC, which is passed
 * verbatim) and a direct-by-URI DELETE primitive for the fallback path.
 * URI resolution itself (quickSearch) is MCP-adapter behavior and does not
 * live in this service.
 *
 * No ADK process-global mutation is performed here: the legacy adapter's
 * `initializeAdk(client)` call was an unused side effect (the delete path
 * never consults ADK) and is intentionally not carried into this shared
 * service.
 */

import type { AdtClient } from '@abapify/adt-client';

export const DELETE_OBJECT_TYPES = [
  'PROG',
  'INCL',
  'CLAS',
  'INTF',
  'FUGR',
  'DEVC',
  'DOMA',
  'DTEL',
  'TABL',
  'STRUCT',
  'DDLS',
  'DCLS',
  'BDEF',
  'SRVD',
  'SRVB',
] as const;

export type DeleteObjectType = (typeof DELETE_OBJECT_TYPES)[number];

export function isDeleteObjectType(type: string): type is DeleteObjectType {
  return (DELETE_OBJECT_TYPES as readonly string[]).includes(type);
}

interface DeleteQueryOptions {
  corrNr?: string;
}

type DeleteOperation = (
  client: AdtClient,
  objectName: string,
  queryOptions: DeleteQueryOptions,
) => Promise<void>;

/**
 * Static whitelisted typed-contract DELETE dispatch. Preserves the exact
 * pre-extraction casing contract: every type except DEVC lowercases the
 * object name at the endpoint boundary.
 */
const DELETE_OBJECT_OPERATIONS = new Map<DeleteObjectType, DeleteOperation>([
  [
    'PROG',
    (client, objectName, queryOptions) =>
      client.adt.programs.programs.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'INCL',
    (client, objectName, queryOptions) =>
      client.adt.programs.includes.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'CLAS',
    (client, objectName, queryOptions) =>
      client.adt.oo.classes.delete(objectName.toLowerCase(), queryOptions),
  ],
  [
    'INTF',
    (client, objectName, queryOptions) =>
      client.adt.oo.interfaces.delete(objectName.toLowerCase(), queryOptions),
  ],
  [
    'FUGR',
    (client, objectName, queryOptions) =>
      client.adt.functions.groups.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'DEVC',
    (client, objectName, queryOptions) =>
      client.adt.packages.delete(objectName, queryOptions),
  ],
  [
    'DOMA',
    (client, objectName, queryOptions) =>
      client.adt.ddic.domains.delete(objectName.toLowerCase(), queryOptions),
  ],
  [
    'DTEL',
    (client, objectName, queryOptions) =>
      client.adt.ddic.dataelements.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'TABL',
    (client, objectName, queryOptions) =>
      client.adt.ddic.tables.delete(objectName.toLowerCase(), queryOptions),
  ],
  [
    'STRUCT',
    (client, objectName, queryOptions) =>
      client.adt.ddic.structures.delete(objectName.toLowerCase(), queryOptions),
  ],
  [
    'DDLS',
    (client, objectName, queryOptions) =>
      client.adt.ddic.ddl.sources.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'DCLS',
    (client, objectName, queryOptions) =>
      client.adt.ddic.dcl.sources.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'BDEF',
    (client, objectName, queryOptions) =>
      client.adt.bo.behaviordefinitions.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'SRVD',
    (client, objectName, queryOptions) =>
      client.adt.ddic.srvd.sources.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
  [
    'SRVB',
    (client, objectName, queryOptions) =>
      client.adt.businessservices.bindings.delete(
        objectName.toLowerCase(),
        queryOptions,
      ),
  ],
]);

/**
 * Execute the typed-contract DELETE for a supported object type. The caller
 * owns type validation through `isDeleteObjectType`; unsupported types
 * return without action exactly as the pre-extraction dispatch did when no
 * operation matched.
 */
export async function deleteAdtObjectTyped(
  client: AdtClient,
  objectType: DeleteObjectType,
  objectName: string,
  transport?: string,
): Promise<void> {
  const operation = DELETE_OBJECT_OPERATIONS.get(objectType);
  if (!operation) return;
  const queryOptions = transport ? { corrNr: transport } : {};
  await operation(client, objectName, queryOptions);
}

/**
 * Execute the direct-by-URI DELETE fallback with optional `corrNr` transport
 * correlation, preserving the exact pre-extraction URL construction.
 */
export async function deleteAdtObjectByUri(
  client: AdtClient,
  uri: string,
  transport?: string,
): Promise<void> {
  const params = new URLSearchParams();
  if (transport) {
    params.set('corrNr', transport);
  }
  const queryString = params.toString();
  const deleteUri = queryString ? `${uri}?${queryString}` : uri;
  await client.fetch(deleteUri, { method: 'DELETE' });
}
