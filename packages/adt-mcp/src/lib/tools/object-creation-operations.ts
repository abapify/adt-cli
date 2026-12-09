/**
 * Shared MCP object-creation operation implementation.
 *
 * The fine-grained `create_object` tool and the canonical `sap_write` facade
 * `create_object_with_source` composite are thin adapters over this module so
 * both surfaces preserve one behavior implementation. The typed payload
 * dispatch itself lives in `@abapify/adt-services`
 * (`services/object-creation`); this module owns only the MCP-shaped outcome
 * projection shared by both adapters.
 */

import type { AdtClient } from '@abapify/adt-client';
import {
  CREATE_OBJECT_TYPES,
  createAdtObject,
  isCreateObjectType,
} from './object-creation';

export interface CreateObjectOperationInput {
  objectType: string;
  objectName: string;
  description: string;
  packageName?: string;
  transport?: string;
}

/**
 * Exact success projection historically returned by fine-grained
 * `create_object` (JSON key order preserved).
 */
export interface CreateObjectSuccessPayload {
  status: 'created';
  objectName: string;
  objectType: string;
  description: string;
  packageName?: string;
}

export type CreateObjectOperationOutcome =
  | { ok: true; payload: CreateObjectSuccessPayload }
  | { ok: false; errorText: string };

/**
 * Execute object creation against an already resolved client.
 *
 * An unsupported object type is a structured non-ok outcome (never thrown).
 * SAP/transport failures propagate as exceptions exactly as they did in the
 * fine-grained adapter, so callers keep their established error prefix.
 */
export async function executeCreateObjectOperation(
  client: AdtClient,
  input: CreateObjectOperationInput,
): Promise<CreateObjectOperationOutcome> {
  const objectType = input.objectType.toUpperCase();
  const objectName = input.objectName.toUpperCase();

  if (!isCreateObjectType(objectType)) {
    return {
      ok: false,
      errorText: `Object type '${objectType}' is not supported. Supported types: ${CREATE_OBJECT_TYPES.join(', ')}`,
    };
  }

  await createAdtObject(client, {
    objectType,
    objectName,
    description: input.description,
    ...(input.packageName !== undefined
      ? { packageName: input.packageName }
      : {}),
    ...(input.transport !== undefined ? { transport: input.transport } : {}),
  });

  return {
    ok: true,
    payload: {
      status: 'created',
      objectName,
      objectType,
      description: input.description,
      packageName: input.packageName?.toUpperCase(),
    },
  };
}
