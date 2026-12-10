/**
 * Shared inspection/projection helpers for dynamic-action MCP tool schemas.
 * The scope catalogue remains the authority for which tools have canonical
 * actions; this module only reads the serialized public schema shape.
 */

import {
  actionClassesForMcpTool,
  type McpOperationClass,
} from './scope-catalogue';

export type ActionSchemaProjection = {
  actionClasses: Readonly<Record<string, McpOperationClass>>;
  actionSchema: Record<string, unknown>;
  actionEnum: readonly string[];
  properties: Record<string, unknown>;
};

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringEnum(value: unknown): readonly string[] | undefined {
  if (
    !Array.isArray(value) ||
    !value.every((action) => typeof action === 'string') ||
    new Set(value).size !== value.length
  ) {
    return undefined;
  }
  return value as readonly string[];
}

/**
 * Tolerantly read a serialized dynamic-action schema. Missing or malformed
 * schema fragments return undefined so discovery projection can remain a
 * non-authoritative no-op; strict registration surfaces use the assertion
 * below instead.
 */
export function readActionSchemaProjection(
  name: string,
  inputSchema: Record<string, unknown>,
): ActionSchemaProjection | undefined {
  const actionClasses = actionClassesForMcpTool(name);
  if (!actionClasses) return undefined;

  const properties = recordValue(inputSchema.properties);
  const actionSchema = recordValue(properties?.action);
  const actionEnum = stringEnum(actionSchema?.enum);
  if (!properties || !actionSchema || !actionEnum) return undefined;

  return {
    actionClasses,
    actionSchema,
    actionEnum,
    properties,
  };
}

/**
 * Validates that a mixed-action tool's public action enum exactly matches the
 * catalogue. This makes an unclassified new action fail closed at startup.
 */
export function assertActionSchemaProjection(
  name: string,
  inputSchema: Record<string, unknown>,
): ActionSchemaProjection | undefined {
  const actionClasses = actionClassesForMcpTool(name);
  if (!actionClasses) return undefined;

  const projection = readActionSchemaProjection(name, inputSchema);
  const catalogueActions = Object.keys(actionClasses);
  if (
    !projection ||
    projection.actionEnum.length !== catalogueActions.length ||
    !projection.actionEnum.every((action) =>
      Object.hasOwn(actionClasses, action),
    )
  ) {
    throw new Error(
      `MCP tool ${name} action schema does not match its scope catalogue`,
    );
  }

  return projection;
}

/** Return a copy of the input schema with only the public action enum changed. */
export function inputSchemaWithActionEnum(
  inputSchema: Record<string, unknown>,
  projection: ActionSchemaProjection,
  actionEnum: readonly string[],
): Record<string, unknown> {
  return {
    ...inputSchema,
    properties: {
      ...projection.properties,
      action: { ...projection.actionSchema, enum: [...actionEnum] },
    },
  };
}
