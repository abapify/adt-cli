/**
 * Shared MCP object-deletion operation implementation.
 *
 * The fine-grained `delete_object` tool and the canonical `sap_write` facade
 * `delete_object` action are thin adapters over this module so both surfaces
 * execute exactly one behavior implementation. The typed-contract and
 * direct-by-URI DELETE mechanics live in `@abapify/adt-services`
 * (`services/object-deletion`); this module owns only the MCP-shaped outcome
 * projection plus the MCP-specific quickSearch URI resolution for the
 * fallback path.
 *
 * The legacy fine-grained adapter additionally called `initializeAdk(client)`.
 * That process-global mutation was an unused side effect — the delete path
 * never consults ADK — and is intentionally not carried into this shared
 * operation. Typed/direct DELETE behavior is unchanged.
 */

import type { AdtClient } from '@abapify/adt-client';
import {
  deleteAdtObjectByUri,
  deleteAdtObjectTyped,
  isDeleteObjectType,
} from '@abapify/adt-services';
import { extractObjectReferences, resolveObjectUri } from './utils';

export interface DeleteObjectOperationInput {
  objectName: string;
  objectType?: string;
  transport?: string;
}

/**
 * Exact success projection historically returned by fine-grained
 * `delete_object` (JSON key order preserved).
 */
export interface DeleteObjectSuccessPayload {
  status: 'deleted';
  objectName: string;
  objectType: string | undefined;
}

export type DeleteObjectOperationOutcome =
  | { ok: true; payload: DeleteObjectSuccessPayload }
  | { ok: false; notFound: true; objectName: string };

/**
 * Destructive fallback resolution must not collapse a qualified subtype to
 * its base object type. Unlike generic read/navigation resolution, a deletion
 * for FUGR/FF may only use a quickSearch hit whose name and exact subtype
 * match; otherwise a same-named function group could be deleted by mistake.
 */
async function resolveDeleteFallbackUri(
  client: AdtClient,
  objectName: string,
  objectType?: string,
): Promise<string | undefined> {
  if (!objectType?.includes('/')) {
    return resolveObjectUri(client, objectName, objectType);
  }

  const searchResult =
    await client.adt.repository.informationsystem.search.quickSearch({
      query: objectName,
      maxResults: 10,
      objectType,
    });
  const match = extractObjectReferences(searchResult).find(
    (object) =>
      String(object.name ?? '').toUpperCase() === objectName &&
      String(object.type ?? '').toUpperCase() === objectType,
  );
  return match?.uri;
}

/**
 * Execute object deletion against an already resolved client.
 *
 * Uppercase normalization is adapter behavior preserved verbatim. A
 * whitelisted supported type dispatches the typed-contract DELETE; every
 * other input resolves the object URI through quickSearch-backed fallback
 * resolution and issues a direct DELETE. Qualified subtype identifiers use
 * exact name+subtype matching so destructive fallback cannot retarget a
 * same-named base object. An unresolved fallback is a structured not-found
 * outcome (never thrown); SAP/transport failures propagate as exceptions
 * exactly as they did in the fine-grained adapter, so callers keep their
 * established error prefix.
 */
export async function executeDeleteObjectOperation(
  client: AdtClient,
  input: DeleteObjectOperationInput,
): Promise<DeleteObjectOperationOutcome> {
  const objectName = input.objectName.toUpperCase();
  const objectType = input.objectType?.toUpperCase();

  if (objectType && isDeleteObjectType(objectType)) {
    await deleteAdtObjectTyped(client, objectType, objectName, input.transport);
  } else {
    const uri = await resolveDeleteFallbackUri(client, objectName, objectType);
    if (!uri) {
      return { ok: false, notFound: true, objectName };
    }
    await deleteAdtObjectByUri(client, uri, input.transport);
  }

  return {
    ok: true,
    payload: { status: 'deleted', objectName, objectType },
  };
}
