/**
 * Tool: sap – explicit hyperfocused universal facade.
 *
 * Discovery is intentionally compact: the fully qualified action enum is the
 * authoritative public contract and action-specific fields are deliberately
 * not repeated as a large union schema. Runtime dispatch still performs the
 * same exact canonical facade action validation before client/SAP I/O.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { executeAdminAction, registerSapAdminTool } from './sap-admin';
import { executeReadAction, registerSapReadTool } from './sap-read';
import { executeSearchAction, registerSapSearchTool } from './sap-search';
import { executeNavigateAction, registerSapNavigateTool } from './sap-navigate';
import { executeQualityAction, registerSapQualityTool } from './sap-quality';
import { executeActivateAction, registerSapActivateTool } from './sap-activate';
import { executeWriteAction, registerSapWriteTool } from './sap-write';
import {
  executeTransportAction,
  registerSapTransportTool,
} from './sap-transport';
import {
  HYPERFOCUSED_ACTION_MATRIX,
  HYPERFOCUSED_ACTIONS,
  parseHyperfocusedAction,
  type CanonicalFacadeOperation,
} from './hyperfocused-actions';

type CanonicalInputSchema = {
  safeParse: (input: unknown) =>
    | { success: true; data: unknown }
    | {
        success: false;
        error: {
          issues: readonly { message: string; path: readonly unknown[] }[];
        };
      };
};

function captureCanonicalSchema(
  captured: Record<string, CanonicalInputSchema>,
  name: unknown,
  inputSchema: unknown,
): void {
  if (typeof name !== 'string' || !inputSchema) return;
  const schema = normalizeObjectSchema(
    inputSchema as Parameters<typeof normalizeObjectSchema>[0],
  );
  if (!schema) {
    throw new Error(`Canonical facade ${name} has no object input schema`);
  }
  captured[name] = schema as unknown as CanonicalInputSchema;
}

/**
 * Capture the exact object schemas the canonical facade registrations expose
 * to the MCP SDK. Registration is side-effect free here: handlers are never
 * invoked and no client or SAP I/O can occur.
 */
function captureCanonicalFacadeInputSchemas(): Record<
  CanonicalFacadeOperation,
  CanonicalInputSchema
> {
  const captured: Record<string, CanonicalInputSchema> = {};
  const captureServer = {
    tool: (...args: unknown[]) => {
      const inputSchema = args.length >= 4 ? args[2] : args[1];
      captureCanonicalSchema(captured, args[0], inputSchema);
      return {};
    },
    registerTool: (
      name: string,
      config: { inputSchema?: unknown },
      _handler: unknown,
    ) => {
      captureCanonicalSchema(captured, name, config.inputSchema);
      return {};
    },
  } as unknown as McpServer;
  const ctx = {} as ToolContext;
  registerSapAdminTool(captureServer, ctx);
  registerSapReadTool(captureServer, ctx);
  registerSapSearchTool(captureServer, ctx);
  registerSapNavigateTool(captureServer, ctx);
  registerSapQualityTool(captureServer, ctx);
  registerSapActivateTool(captureServer, ctx);
  registerSapWriteTool(captureServer, ctx);
  registerSapTransportTool(captureServer, ctx);
  for (const operation of Object.keys(
    HYPERFOCUSED_ACTION_MATRIX,
  ) as CanonicalFacadeOperation[]) {
    if (!captured[operation]) {
      throw new Error(
        `Canonical facade ${operation} input schema was not captured`,
      );
    }
  }
  return captured as Record<CanonicalFacadeOperation, CanonicalInputSchema>;
}

let canonicalFacadeInputSchemas:
  Record<CanonicalFacadeOperation, CanonicalInputSchema> | undefined;

/**
 * Resolve canonical schemas only when the explicit hyperfocused surface is
 * registered. Facade/full/both composition must not pay for or depend on this
 * exact-registration capture merely because the module is imported.
 */
function canonicalInputSchemas(): Record<
  CanonicalFacadeOperation,
  CanonicalInputSchema
> {
  canonicalFacadeInputSchemas ??= captureCanonicalFacadeInputSchemas();
  return canonicalFacadeInputSchemas;
}

function validateCanonicalFacadeInput(args: Record<string, unknown>) {
  const identity = parseHyperfocusedAction(args.action);
  if (!identity) return undefined;
  const canonicalArgs = { ...args, action: identity.action };
  const parsed =
    canonicalInputSchemas()[identity.operation].safeParse(canonicalArgs);
  return { identity, parsed };
}

function hyperfocusedCanonicalRefinement(
  args: Record<string, unknown>,
  ctx: z.RefinementCtx,
): void {
  const validation = validateCanonicalFacadeInput(args);
  if (!validation || validation.parsed.success) return;
  for (const issue of validation.parsed.error.issues) {
    ctx.addIssue({
      code: 'custom',
      message: `Canonical ${validation.identity.operation} input validation failed: ${issue.message}`,
      path: issue.path as (string | number | symbol)[],
    });
  }
}

/**
 * Reproduce the canonical facade SDK parse boundary before the write-safety
 * wrapper can observe input. The action remains fully qualified so downstream
 * canonicalization retains an unambiguous policy/dispatch identity, while all
 * other keys are the parsed canonical facade input (including strict rejection
 * and default unknown-key stripping semantics).
 */
function hyperfocusedCanonicalOverwrite(args: {
  action: string;
  [key: string]: unknown;
}): { action: string; [key: string]: unknown } {
  const validation = validateCanonicalFacadeInput(args);
  if (!validation?.parsed.success) return args;
  return {
    ...(validation.parsed.data as Record<string, unknown>),
    action: validation.identity.qualifiedAction,
  } as { action: string; [key: string]: unknown };
}

type FacadeDispatcher = (
  ctx: ToolContext,
  args: Record<string, unknown>,
  extra: ToolExtra,
) => Promise<TextToolResult>;

/**
 * Dispatch through the existing facade implementations. The assertions use
 * each exported facade dispatcher's own parameter type because the universal
 * runtime cannot express the per-operation action union in one static record;
 * canonicalization above guarantees the matching unqualified action. No
 * operation logic is duplicated here.
 */
const HYPERFOCUSED_DISPATCHERS: ReadonlyMap<
  CanonicalFacadeOperation,
  FacadeDispatcher
> = new Map([
  [
    'sap_admin',
    (ctx, args, extra) =>
      executeAdminAction(
        ctx,
        args as Parameters<typeof executeAdminAction>[1],
        extra,
      ),
  ],
  [
    'sap_read',
    (ctx, args, extra) =>
      executeReadAction(
        ctx,
        args as Parameters<typeof executeReadAction>[1],
        extra,
      ),
  ],
  [
    'sap_search',
    (ctx, args, extra) =>
      executeSearchAction(
        ctx,
        args as Parameters<typeof executeSearchAction>[1],
        extra,
      ),
  ],
  [
    'sap_navigate',
    (ctx, args, extra) =>
      executeNavigateAction(
        ctx,
        args as Parameters<typeof executeNavigateAction>[1],
        extra,
      ),
  ],
  [
    'sap_quality',
    (ctx, args, extra) =>
      executeQualityAction(
        ctx,
        args as Parameters<typeof executeQualityAction>[1],
        extra,
      ),
  ],
  [
    'sap_activate',
    (ctx, args, extra) =>
      executeActivateAction(
        ctx,
        args as Parameters<typeof executeActivateAction>[1],
        extra,
      ),
  ],
  [
    'sap_write',
    (ctx, args, extra) =>
      executeWriteAction(
        ctx,
        args as Parameters<typeof executeWriteAction>[1],
        extra,
      ),
  ],
  [
    'sap_transport',
    (ctx, args, extra) =>
      executeTransportAction(
        ctx,
        args as Parameters<typeof executeTransportAction>[1],
        extra,
      ),
  ],
]);

async function executeHyperfocusedSapAction(
  ctx: ToolContext,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const identity = parseHyperfocusedAction(args.action);
  if (!identity) {
    return errorResult(
      `Unknown sap action: ${typeof args.action === 'string' ? args.action : String(args.action)}. Use one fully qualified canonical facade action.`,
    );
  }
  const dispatcher = HYPERFOCUSED_DISPATCHERS.get(identity.operation);
  if (!dispatcher) {
    return errorResult(
      `Canonical facade operation is not registered for hyperfocused dispatch: ${identity.operation}`,
    );
  }
  const canonicalArgs = { ...args, action: identity.action };
  return dispatcher(ctx, canonicalArgs, extra);
}

const SAP_TOOL_REGISTRATION = {
  toolName: 'sap',
  toolDescription:
    'Hyperfocused universal SAP facade. Requires one fully qualified canonical facade action such as sap_read.source or sap_write.update_source. This compact schema optimizes discovery token cost, not schema guidance: action-specific fields are accepted flat but are validated at runtime against the exact canonical facade action contract before client or SAP I/O. Write-safety policy identity remains the underlying canonical facade operation/action.',
} as const;

export function registerSapTool(server: McpServer, ctx: ToolContext): void {
  // Fail fast during explicit hyperfocused registration if any canonical
  // facade stops exposing a capturable object input schema.
  canonicalInputSchemas();
  server.registerTool(
    SAP_TOOL_REGISTRATION.toolName,
    {
      description: SAP_TOOL_REGISTRATION.toolDescription,
      inputSchema: z
        .looseObject({
          ...sessionOrConnectionShape,
          action: z
            .enum(HYPERFOCUSED_ACTIONS as [string, ...string[]])
            .describe(
              'Fully qualified canonical facade action in the form <operation>.<action>, for example sap_read.source or sap_admin.connect.',
            ),
        })
        .superRefine(hyperfocusedCanonicalRefinement)
        .overwrite(hyperfocusedCanonicalOverwrite),
    },
    async (args, extra) =>
      executeHyperfocusedSapAction(
        ctx,
        args as Record<string, unknown>,
        extra ?? {},
      ),
  );
}
