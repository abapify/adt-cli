/**
 * MCP Server factory
 *
 * Creates a configured McpServer instance with all ADT tools registered.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createAdtClient, type AdtClient } from '@abapify/adt-client';
import { registerToolDefinitions } from './tools/index';
import {
  installWriteSafetyToolListProjection,
  writeSafetyInterceptionWithRuntimeContext,
  writeSafetyServer,
  type McpWriteSafetyAuditOptions,
} from './tools/write-safety';
import { createSourceCapabilityRegistry } from './source-capabilities';
import type { ConnectionParams, ToolContext } from './types';
import type { SessionRegistry } from './session/registry';
import type {
  DestinationContextRegistry,
  RequestIdentity,
} from './session/destination-registry';
import {
  destinationModeServer,
  installDestinationModeToolListProjection,
} from './tools/destination-mode';
import type { McpRequestAccess } from './tools/scope-catalogue';
import {
  resolveMcpWriteSafetyPolicy,
  writeSafetyPolicyFromEnv,
} from './write-safety-config';
import { validateMcpWriteSafetyPolicyForSurface } from './write-safety-surface-validation';
import {
  createJsonlWriteSafetyAuditSink,
  resolveWriteSafetyAuditLogPath,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyPolicy,
} from '@abapify/adt-services';
import { resolveMcpToolSurface, type McpToolSurface } from './tool-surface';
import type { McpToolCallAdmissionHook } from './tools/tool-admission';

export interface McpServerOptions {
  /** Override the client factory – useful for injecting a mock client in tests. */
  clientFactory?: (params: ConnectionParams) => AdtClient;
  /**
   * Session registry, present only in HTTP mode. When supplied, the
   * ToolContext exposes `registry` and a `getSession` closure so that
   * session-scoped tools (added in a later wave) can look up the active
   * SAP connection for the current MCP session.
   */
  registry?: SessionRegistry;
  /**
   * Multi-system resolver. Maps a logical system id (e.g. `DEV`) to
   * concrete `ConnectionParams`. Present only when the HTTP bin has a
   * multi-system configuration loaded.
   */
  resolveSystem?: (systemId: string) => ConnectionParams | undefined;
  /** Enables destination-only schemas and per-destination shared contexts. */
  destinationRegistry?: DestinationContextRegistry;
  /** Derives an audit-safe principal from the authenticated transport. */
  requestIdentity?: (extra: { sessionId?: string }) => RequestIdentity;
  /**
   * Resolves explicit operation classes from trusted transport identity.
   * Only ADT Server destination mode consumes this hook; stdio keeps its
   * existing interactive behaviour.
   */
  requestAccess?: (extra: {
    sessionId?: string;
  }) => McpRequestAccess | undefined;
  /** Deployment-owned atomic authorization hook required by scoped execution. */
  consumeExecutionAuthorization?: NonNullable<
    ToolContext['consumeExecutionAuthorization']
  >;
  /** Deployment-owned terminal outcome hook required by scoped execution. */
  reportExecutionOutcome?: NonNullable<ToolContext['reportExecutionOutcome']>;
  /** Hard-cancellable runtime required for scoped execution. */
  executeWithDeadline?: NonNullable<ToolContext['executeWithDeadline']>;
  /** Private ADT broker resolver for signed frozen-source capabilities. */
  resolveFrozenSource?: NonNullable<ToolContext['resolveFrozenSource']>;
  /** Filesystem roots available to workspace-mutating flow tools. */
  workspaceRoots?: readonly string[];
  /** Optional deployment-owned flow configuration. */
  flowConfig?: ToolContext['flowConfig'];
  /**
   * Deployment/embedding write-safety policy. When omitted, the server loads
   * the strict MCP_WRITE_SAFETY_* environment configuration. The evaluator
   * default remains read-only and fail-closed for writes.
   */
  writeSafetyPolicy?: WriteSafetyPolicy;
  /**
   * Explicit local write-safety JSONL audit path. When omitted,
   * ADT_WRITE_SAFETY_AUDIT_LOG is used; when neither is present audit is off.
   * `null` is a resolved explicit-disabled value and does not re-read env.
   */
  writeSafetyAuditLogPath?: string | null;
  /**
   * Explicit tool surface. Defaults to the canonical `facade` surface when
   * neither the option nor `MCP_TOOL_SURFACE` is set; `full` and `both`
   * remain explicit escape hatches. Invalid values throw. Exact `denyActions`
   * rules whose operations this surface cannot serve fail construction.
   */
  toolSurface?: McpToolSurface;
  /**
   * Trusted transport-owned admission hook for registered tool dispatch.
   * HTTP composition uses this for the session-lifetime per-principal quota;
   * stdio and direct registerTools composition intentionally omit it.
   */
  toolCallAdmission?: McpToolCallAdmissionHook;
}

function resolveServerWriteSafetyPolicy(
  writeSafetyPolicy: WriteSafetyPolicy | undefined,
): ResolvedWriteSafetyPolicy {
  return writeSafetyPolicy === undefined
    ? writeSafetyPolicyFromEnv()
    : resolveMcpWriteSafetyPolicy(writeSafetyPolicy);
}

/**
 * Build an AdtClient from connection parameters using the real HTTP adapter.
 */
function defaultClientFactory(params: ConnectionParams): AdtClient {
  return createAdtClient({
    baseUrl: params.baseUrl,
    username: params.username ?? '',
    password: params.password ?? '',
    client: params.client,
  });
}

type AccessControlOptions = Pick<
  McpServerOptions,
  | 'destinationRegistry'
  | 'requestAccess'
  | 'consumeExecutionAuthorization'
  | 'reportExecutionOutcome'
  | 'executeWithDeadline'
>;

interface GuardedToolRegistration {
  writeSafetyPolicy: WriteSafetyPolicy;
  writeSafetyAudit: McpWriteSafetyAuditOptions;
  accessControl: AccessControlOptions;
  toolSurface: McpToolSurface;
  toolCallAdmission?: McpToolCallAdmissionHook;
}

function registerGuardedTools(
  server: McpServer,
  ctx: ToolContext,
  registration: GuardedToolRegistration,
): void {
  const {
    writeSafetyPolicy,
    writeSafetyAudit,
    accessControl,
    toolSurface,
    toolCallAdmission,
  } = registration;
  const {
    destinationRegistry,
    requestAccess,
    consumeExecutionAuthorization,
    reportExecutionOutcome,
    executeWithDeadline,
  } = accessControl;
  // Trusted transport admission (when present) runs before destination scope
  // resolution and before write-safety audit/evaluation. Write safety itself
  // keeps its existing post-scope beforeExecution order in destination mode;
  // in non-destination mode it is the registration wrapper around every tool.
  const registrationServer = destinationRegistry
    ? destinationModeServer(server, {
        requestAccess,
        ...(toolCallAdmission ? { beforeAdmission: toolCallAdmission } : {}),
        beforeExecution: ({ name, toolArguments, extra }) =>
          writeSafetyInterceptionWithRuntimeContext(
            name,
            toolArguments,
            writeSafetyPolicy,
            writeSafetyAudit,
            extra,
          ),
        consumeExecutionAuthorization,
        reportExecutionOutcome,
        executeWithDeadline,
      })
    : writeSafetyServer(server, writeSafetyPolicy, writeSafetyAudit, {
        ...(toolCallAdmission ? { beforeWriteSafety: toolCallAdmission } : {}),
      });
  registerToolDefinitions(registrationServer, ctx, toolSurface);
  if (destinationRegistry) {
    installDestinationModeToolListProjection(server, {
      requestAccess,
      consumeExecutionAuthorization,
      reportExecutionOutcome,
      executeWithDeadline,
      writeSafetyPolicy,
    });
  } else {
    installWriteSafetyToolListProjection(server);
  }
}

function resolveMcpWriteSafetyAudit(
  writeSafetyAuditLogPath: string | null | undefined,
  requestIdentity: McpServerOptions['requestIdentity'],
): McpWriteSafetyAuditOptions {
  if (writeSafetyAuditLogPath === null) {
    return {
      ...(requestIdentity ? { requestIdentity } : {}),
    };
  }
  const auditPath = resolveWriteSafetyAuditLogPath({
    ...(writeSafetyAuditLogPath !== undefined
      ? { explicitPath: writeSafetyAuditLogPath }
      : {}),
    env: process.env,
  });
  return {
    ...(auditPath ? { sink: createJsonlWriteSafetyAuditSink(auditPath) } : {}),
    ...(requestIdentity ? { requestIdentity } : {}),
  };
}

function createMcpToolContext(options: McpServerOptions): ToolContext {
  const {
    registry,
    clientFactory,
    resolveSystem,
    destinationRegistry,
    requestIdentity,
    requestAccess,
    consumeExecutionAuthorization,
    reportExecutionOutcome,
    executeWithDeadline,
    resolveFrozenSource,
    workspaceRoots,
    flowConfig,
  } = options;

  return {
    getClient: clientFactory ?? defaultClientFactory,
    sourceCapabilities: createSourceCapabilityRegistry(),
    ...(workspaceRoots ? { workspaceRoots } : {}),
    ...(flowConfig ? { flowConfig } : {}),
    ...(registry
      ? {
          registry,
          getSession: (mcpSessionId: string) => registry.get(mcpSessionId),
        }
      : {}),
    ...(resolveSystem ? { resolveSystem } : {}),
    ...(destinationRegistry
      ? {
          destinationRegistry,
          requestIdentity,
          requestAccess,
          ...(consumeExecutionAuthorization
            ? { consumeExecutionAuthorization }
            : {}),
          ...(reportExecutionOutcome ? { reportExecutionOutcome } : {}),
          ...(executeWithDeadline ? { executeWithDeadline } : {}),
          ...(resolveFrozenSource ? { resolveFrozenSource } : {}),
        }
      : {}),
  };
}

export function createMcpServer(options?: McpServerOptions): McpServer {
  const server = new McpServer(
    { name: 'adt-mcp', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  const serverOptions = options ?? {};
  const effectiveWriteSafetyPolicy = resolveServerWriteSafetyPolicy(
    serverOptions.writeSafetyPolicy,
  );
  const effectiveToolSurface = resolveMcpToolSurface(serverOptions.toolSurface);
  validateMcpWriteSafetyPolicyForSurface(
    effectiveWriteSafetyPolicy,
    effectiveToolSurface,
  );
  const writeSafetyAudit = resolveMcpWriteSafetyAudit(
    serverOptions.writeSafetyAuditLogPath,
    serverOptions.requestIdentity,
  );

  registerGuardedTools(server, createMcpToolContext(serverOptions), {
    writeSafetyPolicy: effectiveWriteSafetyPolicy,
    writeSafetyAudit,
    accessControl: serverOptions,
    toolSurface: effectiveToolSurface,
    ...(serverOptions.toolCallAdmission
      ? { toolCallAdmission: serverOptions.toolCallAdmission }
      : {}),
  });

  return server;
}
