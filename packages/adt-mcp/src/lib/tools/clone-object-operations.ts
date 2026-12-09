/**
 * Shared MCP object-clone operation implementation.
 *
 * Fine-grained `clone_object` and the canonical `sap_write` facade
 * `clone_object` action are thin adapters over this module so both surfaces
 * preserve one behavior implementation. Adapter-owned normalization and the
 * exact MCP success/unsupported-type projections live here; transport-
 * agnostic clone mechanics live in `@abapify/adt-services`.
 */

import type { AdtClient } from '@abapify/adt-client';
import { cloneAdtObject, isCloneObjectType } from '@abapify/adt-services';

export interface CloneObjectOperationInput {
  sourceObjectName: string;
  sourceObjectType: string;
  targetObjectName: string;
  targetDescription?: string;
  targetPackage?: string;
  transport?: string;
}

/** Exact success projection historically returned by fine-grained `clone_object`. */
export interface CloneObjectSuccessPayload {
  status: 'cloned';
  sourceObject: {
    name: string;
    type: string;
  };
  targetObject: {
    name: string;
    type: string;
    description: string;
    uri: string;
  };
}

export type CloneObjectOperationOutcome =
  | { ok: true; payload: CloneObjectSuccessPayload }
  | { ok: false; errorText: string };

/** Exact adapter normalization used by the legacy fine-grained implementation. */
export function normalizeCloneObjectType(sourceObjectType: string): string {
  return sourceObjectType.toUpperCase().split('/')[0];
}

export function unsupportedCloneTypeError(sourceObjectType: string): string {
  return `Object type '${sourceObjectType}' is not supported for cloning. Supported types: PROG, CLAS, INTF`;
}

/**
 * Execute object cloning against an already resolved client. Unsupported
 * types are structured non-ok outcomes; SAP/transport failures propagate as
 * exceptions exactly as they did in the fine-grained adapter so callers keep
 * their established `Clone object failed:` prefix.
 */
export async function executeCloneObjectOperation(
  client: AdtClient,
  input: CloneObjectOperationInput,
): Promise<CloneObjectOperationOutcome> {
  const sourceType = normalizeCloneObjectType(input.sourceObjectType);
  const sourceName = input.sourceObjectName.toUpperCase();
  const targetName = input.targetObjectName.toUpperCase();

  if (!isCloneObjectType(sourceType)) {
    return { ok: false, errorText: unsupportedCloneTypeError(sourceType) };
  }

  const cloned = await cloneAdtObject(client, {
    sourceObjectType: sourceType,
    sourceObjectName: sourceName,
    targetObjectName: targetName,
    ...(input.targetDescription !== undefined
      ? { targetDescription: input.targetDescription }
      : {}),
    ...(input.targetPackage !== undefined
      ? { targetPackage: input.targetPackage }
      : {}),
    ...(input.transport !== undefined ? { transport: input.transport } : {}),
  });

  return {
    ok: true,
    payload: {
      status: 'cloned',
      sourceObject: { name: sourceName, type: sourceType },
      targetObject: {
        name: targetName,
        type: sourceType,
        description: cloned.description,
        uri: cloned.targetUri,
      },
    },
  };
}
