/**
 * ABAP repository object cloning mechanics.
 *
 * Transport-agnostic service shared by fine-grained MCP `clone_object` and
 * the opt-in `sap_write` facade `clone_object` action. The module preserves
 * the exact pre-extraction behavior for the supported source-backed types:
 * typed source reads, optional metadata-description fallback, target shell
 * creation through shared typed-contract creation, deterministic target URI
 * construction, then lock/PUT/unlock source copy. It performs no activation
 * and never rolls back or deletes the shell when copying fails.
 *
 * The deterministic URI mapping is deliberately clone-specific. Moving the
 * broader MCP object URI resolver would broaden this slice beyond clone
 * behavior; for exactly the supported types the deterministic mapping is
 * total, so the legacy quickSearch fallback was unreachable.
 */

import type { AdtClient } from '@abapify/adt-client';
import { createLockService, resolveLockCorrelation } from '@abapify/adt-locks';
import { createAdtObject } from '../object-creation/service';

export const CLONE_OBJECT_TYPES = ['PROG', 'CLAS', 'INTF'] as const;

export type CloneObjectType = (typeof CLONE_OBJECT_TYPES)[number];

export interface CloneAdtObjectInput {
  /** Runtime-normalized uppercase base type. */
  sourceObjectType: CloneObjectType;
  /** Uppercase-normalized source object name. */
  sourceObjectName: string;
  /** Uppercase-normalized target object name. */
  targetObjectName: string;
  targetDescription?: string;
  targetPackage?: string;
  transport?: string;
}

export interface CloneAdtObjectResult {
  description: string;
  targetUri: string;
}

export function isCloneObjectType(type: string): type is CloneObjectType {
  return (CLONE_OBJECT_TYPES as readonly string[]).includes(type);
}

type CloneSourceReader = (
  client: AdtClient,
  objectName: string,
) => Promise<string>;

/** Static whitelisted typed-contract source reads for exactly the supported types. */
const CLONE_SOURCE_READERS = new Map<CloneObjectType, CloneSourceReader>([
  [
    'PROG',
    async (client, objectName) =>
      (await client.adt.programs.programs.source.main.get(
        objectName.toLowerCase(),
      )) as string,
  ],
  [
    'CLAS',
    async (client, objectName) =>
      (await client.adt.oo.classes.source.main.get(
        objectName.toLowerCase(),
      )) as string,
  ],
  [
    'INTF',
    async (client, objectName) =>
      (await client.adt.oo.interfaces.source.main.get(
        objectName.toLowerCase(),
      )) as string,
  ],
]);

/** Exact deterministic clone target URI construction for the supported types. */
export function cloneObjectUri(
  objectType: CloneObjectType,
  objectName: string,
): string {
  const name = encodeURIComponent(objectName.toLowerCase());
  switch (objectType) {
    case 'PROG':
      return `/sap/bc/adt/programs/programs/${name}`;
    case 'CLAS':
      return `/sap/bc/adt/oo/classes/${name}`;
    case 'INTF':
      return `/sap/bc/adt/oo/interfaces/${name}`;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function metadataDescription(
  metadata: unknown,
  rootKey: 'abapClass' | 'abapProgram' | 'abapInterface',
): string | undefined {
  if (!isRecord(metadata)) return undefined;
  const root = metadata[rootKey];
  if (!isRecord(root) || typeof root.description !== 'string') {
    return undefined;
  }
  return root.description;
}

async function resolveCloneDescription(
  client: AdtClient,
  sourceType: CloneObjectType,
  sourceName: string,
  targetDescription?: string,
): Promise<string> {
  if (targetDescription) return targetDescription;

  const sourceUri = cloneObjectUri(sourceType, sourceName);
  try {
    const metadata = await client.fetch(sourceUri, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const description =
      metadataDescription(metadata, 'abapClass') ??
      metadataDescription(metadata, 'abapProgram') ??
      metadataDescription(metadata, 'abapInterface');
    return description ? `Copy of ${description}` : `Copy of ${sourceName}`;
  } catch {
    return `Copy of ${sourceName}`;
  }
}

interface CloneSourceCopyInput {
  targetUri: string;
  sourceCode: string;
  targetName: string;
  sourceType: CloneObjectType;
  transport?: string;
}

async function copySourceToClone(
  client: AdtClient,
  input: CloneSourceCopyInput,
): Promise<void> {
  const lockService = createLockService(client);
  let lockHandle: string | undefined;

  try {
    const lockResult = await lockService.lock(input.targetUri, {
      transport: input.transport,
      objectName: input.targetName,
      objectType: input.sourceType,
    });
    lockHandle = lockResult.handle;
    const effectiveTransport = resolveLockCorrelation(
      lockResult,
      input.transport,
    );

    const putParams = new URLSearchParams({
      lockHandle,
      ...(effectiveTransport ? { corrNr: effectiveTransport } : {}),
    });

    await client.fetch(
      `${input.targetUri}/source/main?${putParams.toString()}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'text/plain' },
        body: input.sourceCode,
      },
    );
  } finally {
    if (lockHandle) {
      try {
        await lockService.unlock(input.targetUri, { lockHandle });
      } catch {
        // Preserve the pre-extraction behavior: unlock errors in error paths are ignored.
      }
    }
  }
}

/**
 * Execute the shared clone mechanics against an already resolved client.
 * Adapter layers own input normalization and compatibility projections; this
 * service expects the normalized input documented on `CloneAdtObjectInput`.
 */
export async function cloneAdtObject(
  client: AdtClient,
  input: CloneAdtObjectInput,
): Promise<CloneAdtObjectResult> {
  const description = await resolveCloneDescription(
    client,
    input.sourceObjectType,
    input.sourceObjectName,
    input.targetDescription,
  );

  const reader = CLONE_SOURCE_READERS.get(input.sourceObjectType);
  if (!reader) {
    throw new Error(
      `Object type '${input.sourceObjectType}' is not supported for cloning. Supported types: PROG, CLAS, INTF`,
    );
  }
  const sourceCode = await reader(client, input.sourceObjectName);

  await createAdtObject(client, {
    objectType: input.sourceObjectType,
    objectName: input.targetObjectName,
    description,
    ...(input.targetPackage !== undefined
      ? { packageName: input.targetPackage }
      : {}),
    ...(input.transport !== undefined ? { transport: input.transport } : {}),
  });

  const targetUri = cloneObjectUri(
    input.sourceObjectType,
    input.targetObjectName,
  );

  await copySourceToClone(client, {
    targetUri,
    sourceCode,
    targetName: input.targetObjectName,
    sourceType: input.sourceObjectType,
    ...(input.transport !== undefined ? { transport: input.transport } : {}),
  });

  return { description, targetUri };
}
