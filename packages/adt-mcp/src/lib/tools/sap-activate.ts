/**
 * Tool: sap_activate – canonical activation facade.
 *
 * This facade intentionally covers only object, batch-object, and package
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
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';

export const SAP_ACTIVATE_ACTIONS = ['object', 'objects', 'package'] as const;

export type SapActivateAction = (typeof SAP_ACTIVATE_ACTIONS)[number];

const facadeActivationObjectDescriptor = activationObjectDescriptor.strict();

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

function validateActivateActionInput<Schema extends z.ZodType>(
  action: SapActivateAction,
  schema: Schema,
  args: unknown,
) {
  return validateFacadeActionInput({
    toolName: 'sap_activate',
    action,
    schema,
    args,
    irrelevantFields: ACTIVATE_ACTION_IRRELEVANT_FIELDS[action],
  });
}

export async function executeActivateAction(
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
          ...facadeConnectionArgs(args),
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
          ...facadeConnectionArgs(args),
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
          ...facadeConnectionArgs(args),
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
    'Canonical activation facade: activate one object, an explicit batch of objects, or all inactive objects in a package through one explicit activation action. Exactly object, objects, and package are implemented; unlisted actions fail closed. Activation mutates SAP repository state and requires explicit write and activation policy enablement.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_ACTIVATE_ACTIONS)
        .describe(
          'Activation action to execute. Exactly object, objects, and package are implemented; unlisted actions fail closed.',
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
        .min(1)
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
