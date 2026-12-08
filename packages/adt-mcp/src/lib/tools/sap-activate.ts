/**
 * Tool: sap_activate – opt-in partial activation facade.
 *
 * This slice intentionally covers only object, batch-object, and package
 * activation backed by the current fine-grained tools. Activation mutates SAP
 * repository state and remains write-gated.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import {
  activationObjectDescriptor,
  executeObjectActivation,
  executePackageActivation,
} from './activation-operations';
import type { LegacyConnectionArgs } from './session-helpers';

export const SAP_ACTIVATE_ACTIONS = ['object', 'objects', 'package'] as const;

export type SapActivateAction = (typeof SAP_ACTIVATE_ACTIONS)[number];

const facadeActivationObjectDescriptor = activationObjectDescriptor
  .extend({
    objectName: z.string().min(1).describe('ABAP object name'),
    objectType: z
      .string()
      .min(1)
      .describe('Object type (e.g. PROG, CLAS, INTF)'),
  })
  .strict();

const ACTIVATE_ACTION_INPUT_SCHEMAS = {
  object: z.looseObject({
    objectName: z.string().min(1),
    objectType: z.string().min(1),
  }),
  objects: z.looseObject({
    objects: z.array(facadeActivationObjectDescriptor).min(1),
  }),
  package: z.looseObject({
    packageName: z.string().min(1),
  }),
} as const;

const ACTIVATE_ACTION_IRRELEVANT_FIELDS: Record<
  SapActivateAction,
  readonly string[]
> = {
  object: ['objects', 'packageName'],
  objects: ['objectName', 'objectType', 'packageName'],
  package: ['objectName', 'objectType', 'objects'],
};

function connectionArgs(args: Record<string, unknown>): LegacyConnectionArgs {
  return {
    ...(typeof args.destination === 'string'
      ? { destination: args.destination }
      : {}),
    ...(typeof args.baseUrl === 'string' ? { baseUrl: args.baseUrl } : {}),
    ...(typeof args.client === 'string' ? { client: args.client } : {}),
    ...(typeof args.username === 'string' ? { username: args.username } : {}),
    ...(typeof args.password === 'string' ? { password: args.password } : {}),
    ...(typeof args.systemId === 'string' ? { systemId: args.systemId } : {}),
  };
}

function validationErrorResult(
  action: string,
  issues: readonly z.core.$ZodIssue[],
): TextToolResult {
  const details = issues
    .map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      return `${path}${issue.message}`;
    })
    .join('; ');
  return errorResult(
    `Invalid sap_activate input for action '${action}': ${details || 'input validation failed'}`,
  );
}

function validateActivateActionInput<Schema extends z.ZodType>(
  action: SapActivateAction,
  schema: Schema,
  args: unknown,
):
  | { ok: true; input: z.output<Schema> }
  | { ok: false; result: TextToolResult } {
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const irrelevantFields = ACTIVATE_ACTION_IRRELEVANT_FIELDS[action].filter(
      (field) => (args as Record<string, unknown>)[field] !== undefined,
    );
    if (irrelevantFields.length > 0) {
      return {
        ok: false,
        result: errorResult(
          `Invalid sap_activate input for action '${action}': action does not accept ${irrelevantFields.join(', ')}`,
        ),
      };
    }
  }
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      result: validationErrorResult(action, parsed.error.issues),
    };
  }
  return { ok: true, input: parsed.data };
}

async function executeActivateAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapActivateAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'object': {
      const validated = validateActivateActionInput(
        'object',
        ACTIVATE_ACTION_INPUT_SCHEMAS.object,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeObjectActivation(
        ctx,
        {
          ...connectionArgs(args),
          objectName: validated.input.objectName,
          objectType: validated.input.objectType,
        },
        extra,
      );
    }
    case 'objects': {
      const validated = validateActivateActionInput(
        'objects',
        ACTIVATE_ACTION_INPUT_SCHEMAS.objects,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeObjectActivation(
        ctx,
        {
          ...connectionArgs(args),
          objects: validated.input.objects,
        },
        extra,
      );
    }
    case 'package': {
      const validated = validateActivateActionInput(
        'package',
        ACTIVATE_ACTION_INPUT_SCHEMAS.package,
        args,
      );
      if (!validated.ok) return validated.result;
      return executePackageActivation(
        ctx,
        {
          ...connectionArgs(args),
          packageName: validated.input.packageName,
        },
        extra,
      );
    }
    default:
      return errorResult(`Unknown sap_activate action: ${String(args.action)}`);
  }
}

export function registerSapActivateTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_activate',
    'EXPERIMENTAL partial activation facade: activate one object, an explicit batch of objects, or all inactive objects in a package through one explicit activation action. Only object, objects, and package are implemented in this slice. Activation mutates SAP repository state and requires explicit write and activation policy enablement.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_ACTIVATE_ACTIONS)
        .describe(
          'Activation action to execute. This partial facade implements object, objects, and package only.',
        ),
      objectName: z
        .string()
        .optional()
        .describe('ABAP object name for the object action'),
      objectType: z
        .string()
        .optional()
        .describe(
          'Object type (e.g. PROG, CLAS, INTF) for the object action and for every objects array item',
        ),
      objects: z
        .array(facadeActivationObjectDescriptor)
        .optional()
        .describe(
          'Non-empty array of objects to activate for the objects action; every item requires objectName and objectType',
        ),
      packageName: z
        .string()
        .optional()
        .describe('ABAP package name for the package action'),
      objectUri: z.never().optional(),
      objectUris: z.never().optional(),
    },
    async (args, extra) =>
      executeActivateAction(
        ctx,
        args as Record<string, unknown> & { action: SapActivateAction },
        extra ?? {},
      ),
  );
}
