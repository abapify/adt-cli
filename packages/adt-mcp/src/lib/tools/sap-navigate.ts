/**
 * Tool: sap_navigate – canonical read-only navigation facade.
 *
 * This facade intentionally covers only navigation behavior already implemented
 * by fine-grained MCP tools. It delegates every action to the same operation
 * implementation as the corresponding fine-grained tool. `impact` is a
 * deterministic client-side references+callers composite, not a SAP-native
 * endpoint or complete transitive closure.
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
  executeCallHierarchy,
  executeFindDefinition,
  executeFindReferences,
  executeImpact,
  executeTypeHierarchy,
} from './navigation-operations';

export const SAP_NAVIGATE_ACTIONS = [
  'definition',
  'references',
  'callers',
  'callees',
  'impact',
  'type_hierarchy',
] as const;

export type SapNavigateAction = (typeof SAP_NAVIGATE_ACTIONS)[number];

const boundedMaxResults = z
  .number()
  .int()
  .min(1)
  .max(1000)
  .optional()
  .describe('Maximum number of navigation results (integer, 1-1000)');

const objectTargetSchema = {
  objectName: z.string(),
  maxResults: boundedMaxResults,
} as const;

const NAVIGATE_ACTION_INPUT_SCHEMAS = {
  definition: z.looseObject({
    objectName: z.string(),
    parentObjectName: z.string().optional(),
    parentObjectType: z.string().optional(),
  }),
  references: z.looseObject(objectTargetSchema),
  callers: z.looseObject(objectTargetSchema),
  callees: z.looseObject(objectTargetSchema),
  impact: z.looseObject(objectTargetSchema),
  type_hierarchy: z.looseObject({
    objectName: z.string(),
    objectType: z.enum(['CLAS', 'INTF']).optional(),
    includeSubTypes: z.boolean().optional(),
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
    `Invalid sap_navigate input for action '${action}': ${details || 'input validation failed'}`,
  );
}

function validateNavigateActionInput<Schema extends z.ZodType>(
  action: SapNavigateAction,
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

type NavigateArgs = Record<string, unknown> & { action: SapNavigateAction };

export async function executeNavigateAction(
  ctx: ToolContext,
  args: NavigateArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'definition': {
      const validated = validateNavigateActionInput(
        'definition',
        NAVIGATE_ACTION_INPUT_SCHEMAS.definition,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeFindDefinition(ctx, validated.input, extra);
    }
    case 'references': {
      const validated = validateNavigateActionInput(
        'references',
        NAVIGATE_ACTION_INPUT_SCHEMAS.references,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeFindReferences(ctx, validated.input, extra);
    }
    case 'callers': {
      const validated = validateNavigateActionInput(
        'callers',
        NAVIGATE_ACTION_INPUT_SCHEMAS.callers,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeCallHierarchy(ctx, validated.input, extra, {
        endpoint: 'callers',
        failureLabel: 'Get callers failed',
        resultKey: 'callers',
      });
    }
    case 'callees': {
      const validated = validateNavigateActionInput(
        'callees',
        NAVIGATE_ACTION_INPUT_SCHEMAS.callees,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeCallHierarchy(ctx, validated.input, extra, {
        endpoint: 'callees',
        failureLabel: 'Get callees failed',
        resultKey: 'callees',
      });
    }
    case 'impact': {
      const validated = validateNavigateActionInput(
        'impact',
        NAVIGATE_ACTION_INPUT_SCHEMAS.impact,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeImpact(ctx, validated.input, extra);
    }
    case 'type_hierarchy': {
      if (args.maxResults !== undefined) {
        return errorResult(
          "Invalid sap_navigate input for action 'type_hierarchy': maxResults is not supported by the type hierarchy operation",
        );
      }
      const validated = validateNavigateActionInput(
        'type_hierarchy',
        NAVIGATE_ACTION_INPUT_SCHEMAS.type_hierarchy,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeTypeHierarchy(ctx, validated.input, extra);
    }
    default:
      return errorResult(`Unknown sap_navigate action: ${String(args.action)}`);
  }
}

export function registerSapNavigateTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_navigate',
    'Canonical read-only navigation facade: resolve definitions and analyze references, callers, callees, bounded impact evidence, or type hierarchy through one explicit navigation action. Exactly the actions listed in the action enum are implemented; impact is a deterministic client-side references+callers composite, not SAP-native transitive closure.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_NAVIGATE_ACTIONS)
        .describe(
          'Navigation action to execute. Exactly the read-only navigation actions listed in the enum are implemented.',
        ),
      objectName: z
        .string()
        .optional()
        .describe('ABAP object or symbol name required by every action'),
      objectType: z
        .string()
        .optional()
        .describe(
          'Object type to narrow resolution (for example CLAS, PROG, FUGR). type_hierarchy accepts only CLAS or INTF.',
        ),
      parentObjectName: z
        .string()
        .optional()
        .describe(
          'Optional parent object name for action=definition. This is only a scoping hint: when resolution succeeds the result is the parent object URI with the documented nested-symbol limitation note.',
        ),
      parentObjectType: z
        .string()
        .optional()
        .describe('Optional parent object type hint for action=definition'),
      maxResults: boundedMaxResults.describe(
        'Maximum number of navigation results (integer, 1-1000). Supported only for references, callers, callees, and impact; type_hierarchy rejects it because the hierarchy response has no bounded result-list semantics. Defaults preserve each fine-grained operation: 100 for references and 50 for callers/callees; impact applies one supplied value to both component operations.',
      ),
      includeSubTypes: z
        .boolean()
        .optional()
        .describe(
          'For action=type_hierarchy only, include sub-types (subclasses/implementors) in the result (default: false)',
        ),
      objectUri: z.never().optional(),
      objectUris: z.never().optional(),
    },
    async (args, extra) =>
      executeNavigateAction(
        ctx,
        args as Record<string, unknown> & { action: SapNavigateAction },
        extra ?? {},
      ),
  );
}
