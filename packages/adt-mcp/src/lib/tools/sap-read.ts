/**
 * Tool: sap_read – canonical read facade.
 *
 * This facade intentionally covers only repository/source/package/system reads.
 * It delegates every action to the same operation implementation as the
 * corresponding fine-grained read tool.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  executeObjectRead,
  executeObjectStructureRead,
  executePackageRead,
  executeSourceRead,
  executeSystemInfoRead,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { sourceOperationInputShape } from './get-source';
import { systemInfoReadInputShape } from './system-info';

export const SAP_READ_ACTIONS = [
  'source',
  'object',
  'object_structure',
  'package_overview',
  'system_info',
] as const;

export type SapReadAction = (typeof SAP_READ_ACTIONS)[number];

const objectNameAndTypeSchema = z.looseObject({
  objectName: z.string(),
  objectType: z.string(),
});

const READ_ACTION_INPUT_SCHEMAS = {
  source: z.looseObject({ objectName: z.string() }),
  object: objectNameAndTypeSchema,
  object_structure: objectNameAndTypeSchema,
  package_overview: z.looseObject({ packageName: z.string() }),
  system_info: z.looseObject({}),
} as const;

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
    `Invalid sap_read input for action '${action}': ${details || 'input validation failed'}`,
  );
}

function validateReadActionInput<Schema extends z.ZodType>(
  action: SapReadAction,
  schema: Schema,
  args: unknown,
):
  | { ok: true; input: z.output<Schema> }
  | { ok: false; result: TextToolResult } {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      result: validationErrorResult(action, parsed.error.issues),
    };
  }
  return { ok: true, input: parsed.data };
}

async function executeReadAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapReadAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'source': {
      const validated = validateReadActionInput(
        'source',
        READ_ACTION_INPUT_SCHEMAS.source,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeSourceRead(ctx, validated.input, extra);
    }
    case 'object': {
      const validated = validateReadActionInput(
        'object',
        READ_ACTION_INPUT_SCHEMAS.object,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeObjectRead(ctx, validated.input, extra);
    }
    case 'object_structure': {
      const validated = validateReadActionInput(
        'object_structure',
        READ_ACTION_INPUT_SCHEMAS.object_structure,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeObjectStructureRead(ctx, validated.input, extra);
    }
    case 'package_overview': {
      const validated = validateReadActionInput(
        'package_overview',
        READ_ACTION_INPUT_SCHEMAS.package_overview,
        args,
      );
      if (!validated.ok) return validated.result;
      return executePackageRead(
        ctx,
        { ...validated.input, includeObjects: true },
        extra,
      );
    }
    case 'system_info': {
      const validated = validateReadActionInput(
        'system_info',
        READ_ACTION_INPUT_SCHEMAS.system_info,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeSystemInfoRead(ctx, validated.input, extra);
    }
    default:
      return errorResult(`Unknown sap_read action: ${String(args.action)}`);
  }
}

export function registerSapReadTool(server: McpServer, ctx: ToolContext): void {
  server.tool(
    'sap_read',
    'Canonical read facade: read SAP object source, object metadata, object structure, package overview, or system information through one explicit read action. Exactly the actions listed in the action enum are implemented; unlisted actions fail closed.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_READ_ACTIONS)
        .describe(
          'Read action to execute. Exactly the read actions listed in the enum are implemented.',
        ),
      objectName: z
        .string()
        .optional()
        .describe(
          'ABAP object name for source/object/object_structure actions',
        ),
      objectType: z
        .string()
        .optional()
        .describe(
          'Object type (e.g. PROG, CLAS, INTF, FUGR) for object and object_structure actions; optional acceleration for source.',
        ),
      packageName: z
        .string()
        .optional()
        .describe(
          'ABAP package name for package_overview; object listings are bounded at 1000 returned rows and include truthfulness metadata',
        ),
      version: z
        .enum(['active', 'inactive'])
        .optional()
        .describe('Source/object-structure version (default: active)'),
      include: sourceOperationInputShape.include,
      method: sourceOperationInputShape.method,
      grep: sourceOperationInputShape.grep,
      maxBytes: sourceOperationInputShape.maxBytes,
      format: z
        .enum(['raw', 'structured'])
        .optional()
        .describe(
          'Source output format: raw source text, or structured JSON with class includes and method boundaries (default raw).',
        ),
      scope: systemInfoReadInputShape.scope,
      objectUri: z.never().optional(),
      objectUris: z.never().optional(),
    },
    async (args, extra) =>
      executeReadAction(
        ctx,
        args as Record<string, unknown> & { action: SapReadAction },
        extra ?? {},
      ),
  );
}
