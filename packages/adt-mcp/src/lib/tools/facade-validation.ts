/**
 * Shared validation helpers for opt-in intent facade tools.
 */

import { z } from 'zod';
import { errorResult, type TextToolResult } from './read-operations';
import type { LegacyConnectionArgs } from './session-helpers';

export type FacadeValidationResult<Schema extends z.ZodType> =
  { ok: true; input: z.output<Schema> } | { ok: false; result: TextToolResult };

export function facadeConnectionArgs(
  args: Record<string, unknown>,
): LegacyConnectionArgs {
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

function facadeValidationErrorResult(
  toolName: string,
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
    `Invalid ${toolName} input for action '${action}': ${details || 'input validation failed'}`,
  );
}

export function validateFacadeActionInput<Schema extends z.ZodType>(options: {
  toolName: string;
  action: string;
  schema: Schema;
  args: unknown;
  irrelevantFields?: readonly string[];
}): FacadeValidationResult<Schema> {
  const { toolName, action, schema, args, irrelevantFields = [] } = options;
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const presentIrrelevantFields = irrelevantFields.filter(
      (field) => (args as Record<string, unknown>)[field] !== undefined,
    );
    if (presentIrrelevantFields.length > 0) {
      return {
        ok: false,
        result: errorResult(
          `Invalid ${toolName} input for action '${action}': action does not accept ${presentIrrelevantFields.join(', ')}`,
        ),
      };
    }
  }

  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      result: facadeValidationErrorResult(
        toolName,
        action,
        parsed.error.issues,
      ),
    };
  }
  return { ok: true, input: parsed.data };
}
