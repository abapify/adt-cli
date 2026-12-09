/**
 * Shared activation operation implementations.
 *
 * Fine-grained tools and the canonical facade are thin adapters over these
 * functions so both surfaces preserve one behavior implementation.
 */

import { z } from 'zod';
import type { InferTypedSchema } from '@abapify/adt-schemas';
import { adtcore } from '@abapify/adt-schemas';
import type { ToolContext } from '../types';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';
import { extractObjectReferences, resolveObjectUri } from './utils';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';

/** objectReferences variant of InferTypedSchema<typeof adtcore> */
type ObjectReferencesBody = Extract<
  InferTypedSchema<typeof adtcore>,
  { objectReferences: unknown }
>;

/** Single object descriptor for batch activation. */
export const activationObjectDescriptor = z.object({
  objectName: z.string().min(1).describe('ABAP object name'),
  objectType: z.string().min(1).describe('Object type (e.g. PROG, CLAS, INTF)'),
});

export interface ActivationObjectDescriptor {
  objectName: string;
  objectType: string;
}

export interface ObjectActivationOperationInput extends LegacyConnectionArgs {
  objectName?: string;
  objectType?: string;
  objects?: ActivationObjectDescriptor[];
}

/**
 * Execute the exact object activation behavior shared by `activate_object`
 * and the facade object/objects actions.
 */
export async function executeObjectActivation(
  ctx: ToolContext,
  args: ObjectActivationOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);

    type ObjRef = { uri: string; type: string; name: string };
    const toActivate: ObjRef[] = [];

    const fallbackObjects =
      args.objectName && args.objectType
        ? [{ objectName: args.objectName, objectType: args.objectType }]
        : [];
    const rawObjects =
      args.objects && args.objects.length > 0 ? args.objects : fallbackObjects;

    if (rawObjects.length === 0) {
      return errorResult(
        'Specify either objectName+objectType or a non-empty objects array',
      );
    }

    for (const obj of rawObjects) {
      const uri = await resolveObjectUri(
        client,
        obj.objectName,
        obj.objectType,
      );

      if (!uri) {
        return errorResult(`Object '${obj.objectName}' not found`);
      }

      toActivate.push({
        uri,
        type: obj.objectType.toUpperCase(),
        name: obj.objectName.toUpperCase(),
      });
    }

    // Build typed request body – schema.build() (called by the adapter) serialises to XML
    const body: ObjectReferencesBody = {
      objectReferences: {
        objectReference: toActivate.map((o) => ({
          uri: o.uri,
          type: o.type,
          name: o.name,
        })),
      },
    };

    // Use the typed activation contract – adapter calls adtcore.build(body) for the request
    await client.adt.activation.activate.post(
      { method: 'activate', preauditRequested: true },
      body,
    );

    return successResult({
      status: 'activated',
      count: toActivate.length,
      objects: toActivate.map((o) => ({
        name: o.name,
        type: o.type,
      })),
    });
  } catch (error) {
    return errorResult(
      `Activation failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export interface PackageActivationOperationInput extends LegacyConnectionArgs {
  packageName: string;
}

/**
 * Execute the exact package activation behavior shared by `activate_package`
 * and the facade package action.
 */
export async function executePackageActivation(
  ctx: ToolContext,
  args: PackageActivationOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const packageName = args.packageName.toUpperCase();

    // Step 1: Get list of inactive objects in the package
    const params = new URLSearchParams({ packageName });
    const inactiveResult = await client.fetch(
      `/sap/bc/adt/activation/inactive_objects?${params.toString()}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
      },
    );

    const objects = extractObjectReferences(inactiveResult);

    if (objects.length === 0) {
      return successResult({
        status: 'no_inactive_objects',
        packageName,
        message: 'No inactive objects found in this package',
      });
    }

    const activatableObjects = objects.flatMap((object) =>
      object.uri?.trim() ? [{ ...object, uri: object.uri }] : [],
    );
    if (activatableObjects.length !== objects.length) {
      return errorResult(
        `Package '${packageName}' returned inactive object references without activation URIs`,
      );
    }

    // Step 2: Activate all inactive objects in a single batch call. URI is
    // required; type/name are optional reference metadata and are omitted
    // rather than serialized as empty attributes.
    const body: ObjectReferencesBody = {
      objectReferences: {
        objectReference: activatableObjects.map((object) => ({
          uri: object.uri,
          ...(object.type?.trim() ? { type: object.type } : {}),
          ...(object.name?.trim() ? { name: object.name.toUpperCase() } : {}),
        })),
      },
    };

    await client.adt.activation.activate.post(
      { method: 'activate', preauditRequested: true },
      body,
    );

    return successResult({
      status: 'activated',
      packageName,
      count: objects.length,
      objects: objects.map((o) => ({
        name: o.name,
        type: o.type,
        uri: o.uri,
      })),
    });
  } catch (error) {
    return errorResult(
      `Activate package failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
