/**
 * Tool: sap_search – canonical search facade.
 *
 * This facade intentionally covers only object, object-source, and package
 * search actions. It delegates every action to the same operation
 * implementation as the corresponding fine-grained search tool.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  executeObjectSearch,
  executeObjectSourceSearch,
  executePackageSearch,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { objectSourceSearchInputShape } from './grep-objects';

export const SAP_SEARCH_ACTIONS = [
  'objects',
  'object_source',
  'packages',
] as const;

export type SapSearchAction = (typeof SAP_SEARCH_ACTIONS)[number];

const SEARCH_ACTION_INPUT_SCHEMAS = {
  objects: z.looseObject({ query: z.string() }),
  object_source: z.looseObject({
    pattern: z.string(),
    objects: objectSourceSearchInputShape.objects,
  }),
  packages: z.looseObject({
    pattern: z.string(),
    packageName: z.string(),
  }),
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
    `Invalid sap_search input for action '${action}': ${details || 'input validation failed'}`,
  );
}

function validateSearchActionInput<Schema extends z.ZodType>(
  action: SapSearchAction,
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

export async function executeSearchAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapSearchAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'objects': {
      const validated = validateSearchActionInput(
        'objects',
        SEARCH_ACTION_INPUT_SCHEMAS.objects,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeObjectSearch(ctx, validated.input, extra);
    }
    case 'object_source': {
      const validated = validateSearchActionInput(
        'object_source',
        SEARCH_ACTION_INPUT_SCHEMAS.object_source,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeObjectSourceSearch(ctx, validated.input, extra);
    }
    case 'packages': {
      const validated = validateSearchActionInput(
        'packages',
        SEARCH_ACTION_INPUT_SCHEMAS.packages,
        args,
      );
      if (!validated.ok) return validated.result;
      return executePackageSearch(ctx, validated.input, extra);
    }
    default:
      return errorResult(`Unknown sap_search action: ${String(args.action)}`);
  }
}

export function registerSapSearchTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_search',
    'Canonical search facade: search SAP repository objects, object source, or package source through one explicit search action. Exactly the actions listed in the action enum are implemented; unlisted actions fail closed.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_SEARCH_ACTIONS)
        .describe(
          'Search action to execute. Exactly the search actions listed in the enum are implemented.',
        ),
      query: z
        .string()
        .optional()
        .describe('Repository object search query for action=objects'),
      pattern: z
        .string()
        .optional()
        .describe('Source search pattern for object_source/packages actions'),
      objects: objectSourceSearchInputShape.objects
        .optional()
        .describe(
          'Canonical object name/type pairs for action=object_source. Raw SAP URIs are not accepted.',
        ),
      packageName: z
        .string()
        .optional()
        .describe('ABAP package name for action=packages'),
      includeSubPackages: z
        .boolean()
        .optional()
        .describe(
          'Also search subpackages for action=packages (default: true)',
        ),
      maxResults: z
        .number()
        .optional()
        .describe('Maximum number of results (default: 50)'),
      objectUri: z.never().optional(),
      objectUris: z.never().optional(),
    },
    async (args, extra) =>
      executeSearchAction(
        ctx,
        args as Record<string, unknown> & { action: SapSearchAction },
        extra ?? {},
      ),
  );
}
