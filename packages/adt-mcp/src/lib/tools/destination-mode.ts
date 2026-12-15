/**
 * Registration-time schema guard for the shared ADT Server mode.
 *
 * Tool implementations stay reusable with the legacy CLI/stdio transport:
 * this wrapper changes only their public input contract. The common resolver
 * then turns `destination` into the matching isolated context.
 */

import { z } from 'zod';
import {
  createWriteSafetyRuntimeScope,
  runWithWriteSafetyRuntimeScope,
  type WriteSafetyPolicy,
} from '@abapify/adt-services';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import type {
  McpServer,
  RegisteredTool,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  assertMcpToolIsClassified,
  isMcpDestinationAllowed,
  isMcpToolAllowed,
  isMcpToolResourceAllowed,
  isMcpToolListed,
  safeExecuteOperationForSurfaceAction,
  type McpRequestAccess,
} from './scope-catalogue.js';
import {
  assertActionSchemaProjection as actionSchemaProjection,
  inputSchemaWithActionEnum,
} from './action-schema-projection';
import {
  parseWriteSafetyDenyActionMatchers,
  projectWriteSafetyDeniedToolListEntriesWithMatchers,
} from './write-safety-projection';
import { safeExecuteLimitResult, scopeDeniedResult } from './utils.js';
import type { McpToolCallAdmissionHook } from './tool-admission';

const destination = z
  .string()
  .regex(/^[a-z][a-z0-9-]{1,62}$/u)
  .describe('ADT-managed destination key');

const forbiddenConnectionFields = {
  baseUrl: z.never().optional(),
  client: z.never().optional(),
  username: z.never().optional(),
  password: z.never().optional(),
  systemId: z.never().optional(),
};

function destinationSchema(raw: unknown): Record<string, unknown> {
  const input = raw && typeof raw === 'object' ? raw : {};
  const copy = { ...(input as Record<string, unknown>) };
  // Explicit `never` fields reject rather than silently strip unsafe input.
  const forbiddenKeys = new Set(Object.keys(forbiddenConnectionFields));
  const filtered = Object.fromEntries(
    Object.entries(copy).filter(([key]) => !forbiddenKeys.has(key)),
  );
  return { ...filtered, ...forbiddenConnectionFields, destination };
}

/**
 * `McpServer.tool` accepts only a raw shape and therefore creates a
 * strip-unknown Zod object. Canonical tools have retired raw URI fields that
 * must be both absent from the public schema and rejected if supplied, so they
 * are registered through the strict-schema API below.
 */
const rawUriFieldsByTool = new Map<string, readonly string[]>([
  ['atc_run', ['objectUri']],
  ['find_references', ['objectUri']],
  ['get_callers_of', ['objectUri']],
  ['get_callees_of', ['objectUri']],
  ['get_source_version', ['uri']],
  ['grep_objects', ['objectUris']],
  ['sap_admin', ['objectUri', 'objectUris']],
  ['sap_read', ['objectUri', 'objectUris']],
  ['sap_search', ['objectUri', 'objectUris']],
  ['sap_navigate', ['objectUri', 'objectUris']],
  ['sap_quality', ['objectUri', 'objectUris']],
  ['sap_activate', ['objectUri', 'objectUris']],
  ['sap_write', ['objectUri', 'objectUris']],
  ['sap_transport', ['objectUri', 'objectUris', 'transportUri']],
]);

function strictCanonicalDestinationSchema(name: string, raw: unknown) {
  const schema = destinationSchema(raw);
  const rawFields = rawUriFieldsByTool.get(name) ?? [];
  const filtered = Object.fromEntries(
    Object.entries(schema).filter(([key]) => !rawFields.includes(key)),
  );
  return z.object(filtered as z.ZodRawShape).strict();
}

type Handler = (...handlerArgs: unknown[]) => unknown;

type BeforeExecutionHook = (input: {
  name: string;
  toolArguments: Record<string, unknown>;
  extra: { sessionId?: string };
}) => unknown | Promise<unknown>;

export interface DestinationModeOptions {
  /**
   * Resolves trusted access for each dispatch. It receives MCP transport
   * context only; tool arguments cannot select or expand a class.
   */
  requestAccess?: (extra: {
    sessionId?: string;
  }) => McpRequestAccess | undefined;
  /**
   * Optional pre-scope admission inside registered tool dispatch. It runs
   * before trusted access resolution, write-safety evaluation/audit,
   * counters, one-shot grant consumption, or handler I/O. A non-undefined
   * result is terminal; undefined continues normal dispatch.
   */
  beforeAdmission?: McpToolCallAdmissionHook;
  /**
   * Optional interception after trusted scope admission but before counters,
   * one-shot grant consumption, or handler I/O. A non-undefined result is the
   * terminal tool result; undefined continues normal dispatch.
   */
  beforeExecution?: BeforeExecutionHook;
  consumeExecutionAuthorization?: NonNullable<
    ToolContext['consumeExecutionAuthorization']
  >;
  reportExecutionOutcome?: NonNullable<ToolContext['reportExecutionOutcome']>;
  executeWithDeadline?: NonNullable<ToolContext['executeWithDeadline']>;
}

export interface DestinationModeToolListProjectionOptions extends DestinationModeOptions {
  /**
   * Static startup/embedding write-safety policy used only for discovery
   * projection. Enforcement remains in beforeExecution/registered handlers.
   */
  writeSafetyPolicy?: WriteSafetyPolicy;
  /**
   * Additional non-authoritative narrowing projection applied after access
   * projection and static write-safety projection. It must never add/reorder
   * entries or mutate registered handlers.
   */
  dynamicProjectEntries?: (
    entries: readonly DestinationToolListEntry[],
    extra: { sessionId?: string },
    access: McpRequestAccess | undefined,
  ) => readonly DestinationToolListEntry[];
}

type DestinationToolListEntry = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: RegisteredTool['annotations'];
};

const destinationToolInventories = new WeakMap<
  McpServer,
  Map<string, DestinationToolListEntry>
>();

function isToolErrorResult(result: unknown): boolean {
  return (
    !!result &&
    typeof result === 'object' &&
    !Array.isArray(result) &&
    (result as { isError?: unknown }).isError === true
  );
}

type DispatchCounter = { admitted: number };

function toolListEntry(
  name: string,
  tool: RegisteredTool,
): DestinationToolListEntry {
  if (!tool.inputSchema) {
    throw new Error(`MCP tool ${name} must declare an input schema`);
  }
  return {
    name,
    ...(tool.description ? { description: tool.description } : {}),
    inputSchema: toJsonSchemaCompat(tool.inputSchema),
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
  };
}

function normalizeToolArgs(args: unknown[]): {
  name: string;
  description: string | undefined;
  inputSchema: unknown;
  annotations: RegisteredTool['annotations'] | undefined;
  handler: unknown;
} {
  if (args.length < 3) {
    throw new TypeError('MCP tools must declare an input schema and handler');
  }
  const name = args[0];
  if (typeof name !== 'string') {
    throw new TypeError('MCP tools must declare a string name');
  }
  const handler = args.at(-1);
  const hasDescription = typeof args[1] === 'string' && args.length >= 4;
  const description =
    hasDescription && typeof args[1] === 'string' ? args[1] : undefined;
  const inputSchema = args[hasDescription ? 2 : 1];
  const annotationsIndex = hasDescription ? 3 : 2;
  const annotations =
    args.length > annotationsIndex + 1
      ? (args[annotationsIndex] as RegisteredTool['annotations'])
      : undefined;
  return { name, description, inputSchema, annotations, handler };
}

function transformToolInput(
  name: string,
  inputSchema: unknown,
  target: McpServer,
): {
  transformedInputSchema: unknown;
  strictInputSchema:
    ReturnType<typeof strictCanonicalDestinationSchema> | undefined;
  useRegisterTool: boolean;
} {
  const requiresStrictCanonicalSchema = rawUriFieldsByTool.has(name);
  const supportsStrictCanonicalSchema =
    typeof (target as unknown as { registerTool?: unknown }).registerTool ===
    'function';
  if (requiresStrictCanonicalSchema && supportsStrictCanonicalSchema) {
    return {
      transformedInputSchema: inputSchema,
      strictInputSchema: strictCanonicalDestinationSchema(name, inputSchema),
      useRegisterTool: true,
    };
  }
  return {
    transformedInputSchema: destinationSchema(inputSchema),
    strictInputSchema: undefined,
    useRegisterTool: false,
  };
}

type HandlerArgs = {
  toolArguments: Record<string, unknown>;
  extra: { sessionId?: string };
};

function parseHandlerArgs(handlerArgs: unknown[]): HandlerArgs {
  const toolArguments =
    handlerArgs[0] && typeof handlerArgs[0] === 'object'
      ? (handlerArgs[0] as Record<string, unknown>)
      : {};
  const extra =
    handlerArgs[1] && typeof handlerArgs[1] === 'object'
      ? (handlerArgs[1] as { sessionId?: string })
      : {};
  return { toolArguments, extra };
}

function isScopeAllowed(
  access: McpRequestAccess | undefined,
  name: string,
  toolArguments: Record<string, unknown>,
): boolean {
  return (
    isMcpToolAllowed(access, name, toolArguments) &&
    isMcpToolResourceAllowed(access, name, toolArguments) &&
    isMcpDestinationAllowed(access, toolArguments.destination)
  );
}

function reserveCounter(
  scoped: NonNullable<McpRequestAccess['scoped']>,
  counters: Map<string, DispatchCounter>,
): boolean {
  const existing = counters.get(scoped.executionId);
  const counter = existing ?? { admitted: 0 };
  counter.admitted++;
  if (counter.admitted > scoped.maxToolCalls) {
    counter.admitted--;
    if (counter.admitted <= 0) {
      counters.delete(scoped.executionId);
    } else {
      counters.set(scoped.executionId, counter); // nosemgrep
    }
    return false;
  }
  counters.set(scoped.executionId, counter); // nosemgrep
  return true;
}

function releaseCounter(
  scoped: NonNullable<McpRequestAccess['scoped']>,
  counters: Map<string, DispatchCounter>,
): void {
  const counter = counters.get(scoped.executionId);
  if (!counter) return;
  counter.admitted--;
  if (counter.admitted <= 0) {
    counters.delete(scoped.executionId);
  } else {
    counters.set(scoped.executionId, counter); // nosemgrep
  }
}

async function runSafeExecution(context: {
  handler: Handler;
  handlerArgs: unknown[];
  scoped: NonNullable<McpRequestAccess['scoped']>;
  toolArguments: Record<string, unknown>;
  options: DestinationModeOptions;
  counters: Map<string, DispatchCounter>;
}): Promise<unknown> {
  const { handler, handlerArgs, scoped, toolArguments, options, counters } =
    context;
  const policy = scoped.safeExecutePolicy;
  const { authorizationId, authorizationToken } = scoped;
  const destinationKey = toolArguments.destination;
  const {
    consumeExecutionAuthorization,
    reportExecutionOutcome,
    executeWithDeadline,
  } = options;
  if (
    !policy ||
    !authorizationId ||
    !authorizationToken ||
    typeof destinationKey !== 'string' ||
    !consumeExecutionAuthorization ||
    !reportExecutionOutcome ||
    !executeWithDeadline
  ) {
    return scopeDeniedResult();
  }

  if (!reserveCounter(scoped, counters)) return scopeDeniedResult();

  try {
    const consumed = await consumeExecutionAuthorization({
      authorizationId,
      authorizationToken,
      principal: scoped.principal,
      scopeId: scoped.scopeId,
      executionId: scoped.executionId,
      systemSid: scoped.systemSid,
      resourceKeys: scoped.resourceKeys,
      destination: destinationKey,
      operationId: policy.operationId,
      policy,
    });
    if (!consumed) {
      releaseCounter(scoped, counters);
      return scopeDeniedResult();
    }
  } catch {
    releaseCounter(scoped, counters);
    return scopeDeniedResult();
  }

  let outcome: 'succeeded' | 'failed' | 'outcome_unknown';
  let result: unknown;
  try {
    result = await executeWithDeadline({
      maxDurationMs: policy.maxDurationMs,
      operation: async () => await handler(...handlerArgs),
    });
    if (
      new TextEncoder().encode(JSON.stringify(result)).byteLength >
      policy.maxResultBytes
    ) {
      result = safeExecuteLimitResult('safe_execute_limit_exceeded');
    }
    outcome = isToolErrorResult(result) ? 'failed' : 'succeeded';
  } catch {
    outcome = 'outcome_unknown';
    result = safeExecuteLimitResult('outcome_unknown');
  }

  try {
    const recorded = await reportExecutionOutcome({
      authorizationId,
      authorizationToken,
      outcome,
    });
    if (!recorded) result = safeExecuteLimitResult('outcome_unknown');
  } catch {
    result = safeExecuteLimitResult('outcome_unknown');
  }
  return result;
}

function wrapToolHandler(
  handler: Handler,
  name: string,
  options: DestinationModeOptions,
  counters: Map<string, DispatchCounter>,
): Handler {
  return async (...handlerArgs: unknown[]) =>
    runWithWriteSafetyRuntimeScope(
      createWriteSafetyRuntimeScope(),
      async () => {
        const { toolArguments, extra } = parseHandlerArgs(handlerArgs);
        const beforeAdmissionResult = await options.beforeAdmission?.({
          name,
          toolArguments,
          extra,
        });
        if (beforeAdmissionResult !== undefined) return beforeAdmissionResult;

        let access: McpRequestAccess | undefined;
        try {
          access = options.requestAccess?.(extra);
        } catch {
          return scopeDeniedResult();
        }
        if (!isScopeAllowed(access, name, toolArguments)) {
          return scopeDeniedResult();
        }
        const beforeResult = await options.beforeExecution?.({
          name,
          toolArguments,
          extra,
        });
        if (beforeResult !== undefined) return beforeResult;

        const scoped = access?.scoped;
        if (scoped) {
          if (scoped.operationClass === 'safe_execute') {
            return await runSafeExecution({
              handler,
              handlerArgs,
              scoped,
              toolArguments,
              options,
              counters,
            });
          }
          if (!reserveCounter(scoped, counters)) return scopeDeniedResult();
        }
        return await handler(...handlerArgs);
      },
    );
}

function registerDestinationTool(context: {
  target: McpServer;
  name: string;
  description: string | undefined;
  transformedInputSchema: unknown;
  strictInputSchema:
    ReturnType<typeof strictCanonicalDestinationSchema> | undefined;
  wrappedHandler: Handler;
  useRegisterTool: boolean;
  annotations: RegisteredTool['annotations'] | undefined;
  title: string | undefined;
  outputSchema: unknown;
  meta: Record<string, unknown> | undefined;
}): RegisteredTool {
  const {
    target,
    name,
    description,
    transformedInputSchema,
    strictInputSchema,
    wrappedHandler,
    useRegisterTool,
    annotations,
    title,
    outputSchema,
    meta,
  } = context;
  if (useRegisterTool) {
    if (!strictInputSchema) {
      throw new Error(`MCP tool ${name} must declare a strict input schema`);
    }
    return target.registerTool(
      name,
      {
        title,
        description,
        inputSchema: strictInputSchema,
        outputSchema: outputSchema as never,
        annotations,
        _meta: meta,
      },
      wrappedHandler as never,
    );
  }
  const processedArgs: unknown[] = [name];
  if (description !== undefined) processedArgs.push(description);
  processedArgs.push(transformedInputSchema);
  if (annotations) processedArgs.push(annotations);
  processedArgs.push(wrappedHandler);
  return Reflect.apply(target.tool, target, processedArgs);
}

function toolListEntryForAccess(
  tool: DestinationToolListEntry,
  access: McpRequestAccess | undefined,
): DestinationToolListEntry {
  const projection = actionSchemaProjection(tool.name, tool.inputSchema);
  if (!projection) return tool;

  const visibleActions = projection.actionEnum.filter((action) => {
    const operationClass = projection.actionClasses[action];
    if (!operationClass || !access?.classes.includes(operationClass)) {
      return false;
    }
    const policyOperation = access.scoped?.safeExecutePolicy?.operationId;
    if (operationClass !== 'safe_execute' || !policyOperation) return true;
    return (
      safeExecuteOperationForSurfaceAction(tool.name, action) ===
      policyOperation
    );
  });

  return {
    ...tool,
    inputSchema: inputSchemaWithActionEnum(
      tool.inputSchema,
      projection,
      visibleActions,
    ),
  };
}

function zodInputShape(inputSchema: unknown): unknown {
  return inputSchema instanceof z.ZodObject ? inputSchema.shape : inputSchema;
}

function registerDestinationModeTool(context: {
  target: McpServer;
  inventory: Map<string, DestinationToolListEntry>;
  counters: Map<string, DispatchCounter>;
  options: DestinationModeOptions;
  name: string;
  description: string | undefined;
  inputSchema: unknown;
  annotations: RegisteredTool['annotations'] | undefined;
  title: string | undefined;
  outputSchema: unknown;
  meta: Record<string, unknown> | undefined;
  forceRegisterTool: boolean;
  handler: unknown;
}): RegisteredTool {
  const {
    target,
    inventory,
    counters,
    options,
    name,
    description,
    inputSchema,
    annotations,
    title,
    outputSchema,
    meta,
    forceRegisterTool,
    handler,
  } = context;
  assertMcpToolIsClassified(name);
  if (typeof handler !== 'function') {
    throw new TypeError(`MCP tool ${name} must declare a handler`);
  }
  const rawInputShape = zodInputShape(inputSchema);
  const transform = transformToolInput(name, rawInputShape, target);
  const transformedInputSchema = transform.transformedInputSchema;
  const strictInputSchema =
    transform.strictInputSchema ??
    (forceRegisterTool
      ? strictCanonicalDestinationSchema(name, rawInputShape)
      : undefined);
  const useRegisterTool = transform.useRegisterTool || forceRegisterTool;
  const wrappedHandler = wrapToolHandler(
    handler as Handler,
    name,
    options,
    counters,
  );
  const registeredTool = registerDestinationTool({
    target,
    name,
    description,
    transformedInputSchema,
    strictInputSchema,
    wrappedHandler,
    useRegisterTool,
    annotations,
    title,
    outputSchema,
    meta,
  });
  if (!registeredTool) return registeredTool;
  const entry = toolListEntry(name, registeredTool);
  actionSchemaProjection(name, entry.inputSchema);
  inventory.set(name, entry);
  return registeredTool;
}

/**
 * View of an MCP server that rewrites every registered ADT tool schema to the
 * safe destination contract. All current registered tools are SAP-facing;
 * infrastructure-only tools must be registered directly on the original
 * server when introduced.
 */
export function destinationModeServer(
  server: McpServer,
  options: DestinationModeOptions = {},
): McpServer {
  const inventory = new Map<string, DestinationToolListEntry>();
  const counters = new Map<string, DispatchCounter>();
  destinationToolInventories.set(server, inventory);
  return new Proxy(server, {
    get(target, property, receiver) {
      if (property === 'tool') {
        return (...args: unknown[]) => {
          const { name, description, inputSchema, annotations, handler } =
            normalizeToolArgs(args);
          return registerDestinationModeTool({
            target,
            inventory,
            counters,
            options,
            name,
            description,
            inputSchema,
            annotations,
            title: undefined,
            outputSchema: undefined,
            meta: undefined,
            forceRegisterTool: false,
            handler,
          });
        };
      }
      if (property === 'registerTool') {
        return (
          name: string,
          config: {
            title?: string;
            description?: string;
            inputSchema?: unknown;
            outputSchema?: unknown;
            annotations?: RegisteredTool['annotations'];
            _meta?: Record<string, unknown>;
          },
          handler: unknown,
        ) =>
          registerDestinationModeTool({
            target,
            inventory,
            counters,
            options,
            name,
            description: config.description,
            inputSchema: config.inputSchema,
            annotations: config.annotations,
            title: config.title,
            outputSchema: config.outputSchema,
            meta: config._meta,
            forceRegisterTool: true,
            handler,
          });
      }
      return Reflect.get(target, property, receiver);
    },
  }) as McpServer;
}

/**
 * Replaces the SDK's all-tools handler after registration with a session-aware
 * view. The authoritative SDK registry is left intact so hidden tools retain
 * their normal handler and can return `mcp_scope_denied` on direct calls.
 */
export function installDestinationModeToolListProjection(
  server: McpServer,
  options: DestinationModeToolListProjectionOptions = {},
): void {
  const inventory = destinationToolInventories.get(server);
  if (!inventory) {
    throw new Error('Destination MCP tool inventory is not initialized');
  }
  // Discovery reflects the startup/embedding policy snapshot. Access itself
  // remains request-aware through the trusted requestAccess hook.
  const writeSafetyDenyMatchers = parseWriteSafetyDenyActionMatchers([
    ...(options.writeSafetyPolicy?.denyActions ?? []),
  ]);
  server.server.setRequestHandler(ListToolsRequestSchema, (_request, extra) => {
    let access: McpRequestAccess | undefined;
    try {
      access = options.requestAccess?.({ sessionId: extra.sessionId });
    } catch {
      access = undefined;
    }
    const accessVisibleTools = Array.from(inventory.values())
      .filter((tool) => {
        if (!isMcpToolListed(access, tool.name)) return false;
        if (access?.scoped?.operationClass === 'safe_execute') {
          return (
            typeof options.consumeExecutionAuthorization === 'function' &&
            typeof options.reportExecutionOutcome === 'function' &&
            typeof options.executeWithDeadline === 'function'
          );
        }
        return true;
      })
      .map((tool) => toolListEntryForAccess(tool, access));
    const staticallyProjected =
      projectWriteSafetyDeniedToolListEntriesWithMatchers(
        accessVisibleTools,
        writeSafetyDenyMatchers,
      );
    return {
      tools: [
        ...(options.dynamicProjectEntries?.(
          staticallyProjected,
          { sessionId: extra.sessionId },
          access,
        ) ?? staticallyProjected),
      ],
    };
  });
}
