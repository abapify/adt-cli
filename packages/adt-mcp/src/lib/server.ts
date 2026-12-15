/**
 * MCP Server factory
 *
 * Creates a configured McpServer instance with all ADT tools registered.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  createAdtClient,
  type AdtClient,
  type SapRequestSemaphore,
} from '@abapify/adt-client';
import { registerToolDefinitions } from './tools/index';
import {
  evaluateMcpWriteSafety,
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
  digestControlPlaneJson,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyPolicy,
} from '@abapify/adt-services';
import { resolveMcpToolSurface, type McpToolSurface } from './tool-surface';
import type { McpToolCallAdmissionHook } from './tools/tool-admission';
import {
  controlPlaneMcpAccessScopeState,
  createMcpControlPlaneIntegration,
  type McpControlPlaneIntegration,
  type McpControlPlaneIntegrationOptions,
} from './tools/control-plane';
import { resolveSapRequestSemaphore } from './sap-concurrency';

export interface McpServerOptions {
  /** Override the client factory – useful for injecting a mock client in tests. */
  clientFactory?: (params: ConnectionParams) => AdtClient;
  /**
   * Positive SAP-bound concurrency limit for default-created clients.
   * Defaults to MCP_SAP_MAX_CONCURRENT_REQUESTS or 10. Cannot be combined
   * with `sapRequestSemaphore`.
   */
  sapMaxConcurrentRequests?: number;
  /**
   * Advanced embedder-owned shared SAP request semaphore. Cannot be combined
   * with `sapMaxConcurrentRequests`. A custom `clientFactory` must preserve or
   * inject this semaphore itself because it replaces the default factory.
   */
  sapRequestSemaphore?: SapRequestSemaphore;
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
   * remain explicit escape hatches, while `hyperfocused` is the explicit
   * one-tool low-discovery-cost surface. Invalid values throw. Exact
   * `denyActions` rules whose operations this surface cannot serve fail
   * construction.
   */
  toolSurface?: McpToolSurface;
  /**
   * Trusted transport-owned admission hook for registered tool dispatch.
   * HTTP composition uses this for the session-lifetime per-principal quota;
   * stdio and direct registerTools composition intentionally omit it.
   */
  toolCallAdmission?: McpToolCallAdmissionHook;
  /**
   * Optional externally activated control-plane runtime. Evidence is
   * transport-owned and never accepted from tool arguments. Activation,
   * trust-anchor selection, and rollout/rollback orchestration stay outside
   * the MCP server.
   */
  controlPlane?: Omit<McpControlPlaneIntegrationOptions, 'staticPolicyDigest'>;
}

function resolveServerWriteSafetyPolicy(
  writeSafetyPolicy: WriteSafetyPolicy | undefined,
): ResolvedWriteSafetyPolicy {
  return writeSafetyPolicy === undefined
    ? writeSafetyPolicyFromEnv()
    : resolveMcpWriteSafetyPolicy(writeSafetyPolicy);
}

const INVOCATION_CONTEXT_REQUIRED_REASON_CODES = new Set<string | undefined>([
  'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
  'WRITE_SAFETY_PACKAGE_REQUIRED',
  'WRITE_SAFETY_TRANSPORT_REQUIRED',
]);

function policyWithoutInvocationScopeRestrictions(
  policy: ResolvedWriteSafetyPolicy,
): ResolvedWriteSafetyPolicy {
  return {
    ...policy,
    allowObjectTypes: [],
    denyObjectTypes: [],
    allowPackagePatterns: [],
    denyPackagePatterns: [],
    allowTransports: [],
    denyTransports: [],
  };
}

/**
 * tools/list lacks caller object/package/transport arguments. Defer only those
 * scope checks while preserving argument-independent write/risk denials.
 */
function evaluateMcpDiscoveryWriteSafety(
  operation: string,
  args: Readonly<Record<string, unknown>>,
  policy: ResolvedWriteSafetyPolicy,
): { readonly decision: 'allow' | 'deny'; readonly reasonCode?: string } {
  const decision = evaluateMcpWriteSafety(operation, args, policy, {
    fixedInputOnly: true,
  });
  if (
    decision?.decision !== 'deny' ||
    !INVOCATION_CONTEXT_REQUIRED_REASON_CODES.has(decision.reasonCode)
  ) {
    return decision ?? { decision: 'allow' };
  }
  return (
    evaluateMcpWriteSafety(
      operation,
      args,
      policyWithoutInvocationScopeRestrictions(policy),
      { fixedInputOnly: true },
    ) ?? { decision: 'allow' }
  );
}

/**
 * Build an AdtClient from connection parameters using the real HTTP adapter.
 */
function defaultClientFactory(
  params: ConnectionParams,
  sapRequestSemaphore: SapRequestSemaphore,
): AdtClient {
  return createAdtClient({
    baseUrl: params.baseUrl,
    username: params.username ?? '',
    password: params.password ?? '',
    client: params.client,
    sapRequestSemaphore,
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
  controlPlaneIntegration?: McpControlPlaneIntegration;
}

function destinationRegistrationServer(
  server: McpServer,
  registration: GuardedToolRegistration,
): McpServer {
  const {
    writeSafetyPolicy,
    writeSafetyAudit,
    accessControl,
    toolCallAdmission,
    controlPlaneIntegration,
  } = registration;
  const {
    requestAccess,
    consumeExecutionAuthorization,
    reportExecutionOutcome,
    executeWithDeadline,
  } = accessControl;
  return destinationModeServer(server, {
    requestAccess,
    ...(toolCallAdmission ? { beforeAdmission: toolCallAdmission } : {}),
    beforeExecution: ({ name, toolArguments, extra }) => {
      const controlPlaneInvocation = controlPlaneIntegration?.prepareInvocation(
        {
          name,
          toolArguments,
          extra,
        },
      );
      const writeSafetyResult = writeSafetyInterceptionWithRuntimeContext(
        name,
        toolArguments,
        writeSafetyPolicy,
        writeSafetyAudit,
        extra,
        {
          ...(controlPlaneInvocation
            ? {
                effectiveInvocationEnforcers: () =>
                  controlPlaneInvocation.effectiveInvocationEnforcers,
              }
            : {}),
        },
      );
      if (writeSafetyResult !== undefined) return writeSafetyResult;
      return controlPlaneInvocation?.interceptDirectCall();
    },
    consumeExecutionAuthorization,
    reportExecutionOutcome,
    executeWithDeadline,
  });
}

function guardedRegistrationServer(
  server: McpServer,
  registration: GuardedToolRegistration,
): McpServer {
  const {
    writeSafetyPolicy,
    writeSafetyAudit,
    accessControl,
    toolCallAdmission,
    controlPlaneIntegration,
  } = registration;
  if (accessControl.destinationRegistry !== undefined) {
    return destinationRegistrationServer(server, registration);
  }
  return writeSafetyServer(server, writeSafetyPolicy, writeSafetyAudit, {
    ...(toolCallAdmission ? { beforeWriteSafety: toolCallAdmission } : {}),
    ...(controlPlaneIntegration
      ? {
          invocationHooks: (input) => {
            const prepared = controlPlaneIntegration.prepareInvocation(input);
            return {
              beforeWriteSafety: () => prepared.admitDispatch(),
              afterWriteSafety: () => prepared.interceptDirectCall(),
              effectiveInvocationEnforcers: () =>
                prepared.effectiveInvocationEnforcers,
            };
          },
        }
      : {}),
  });
}

function installGuardedToolListProjection(
  server: McpServer,
  registration: GuardedToolRegistration,
): void {
  const { writeSafetyPolicy, accessControl, controlPlaneIntegration } =
    registration;
  const {
    requestAccess,
    consumeExecutionAuthorization,
    reportExecutionOutcome,
    executeWithDeadline,
    destinationRegistry,
  } = accessControl;
  if (destinationRegistry !== undefined) {
    installDestinationModeToolListProjection(server, {
      requestAccess,
      consumeExecutionAuthorization,
      reportExecutionOutcome,
      executeWithDeadline,
      writeSafetyPolicy,
      ...(controlPlaneIntegration
        ? {
            dynamicProjectEntries: (entries, extra, access) =>
              controlPlaneIntegration.projectToolListEntries(
                entries,
                extra,
                controlPlaneMcpAccessScopeState(access),
              ),
          }
        : {}),
    });
    return;
  }
  installWriteSafetyToolListProjection(server, {
    ...(controlPlaneIntegration
      ? {
          dynamicProjectEntries: (entries, extra) =>
            controlPlaneIntegration.projectToolListEntries(entries, extra),
        }
      : {}),
  });
}

function registerGuardedTools(
  server: McpServer,
  ctx: ToolContext,
  registration: GuardedToolRegistration,
): void {
  // Trusted transport admission (when present) runs before destination scope
  // resolution and before write-safety audit/evaluation. Write safety itself
  // keeps its existing post-scope beforeExecution order in destination mode;
  // in non-destination mode it is the registration wrapper around every tool.
  const registrationServer = guardedRegistrationServer(server, registration);
  registerToolDefinitions(registrationServer, ctx, registration.toolSurface);
  installGuardedToolListProjection(server, registration);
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

function createMcpToolContext(
  options: McpServerOptions,
  sapRequestSemaphore: SapRequestSemaphore,
): ToolContext {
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
    getClient:
      clientFactory ??
      ((params: ConnectionParams) =>
        defaultClientFactory(params, sapRequestSemaphore)),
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

function createServerControlPlaneIntegration(
  serverOptions: McpServerOptions,
  effectiveWriteSafetyPolicy: ResolvedWriteSafetyPolicy,
  effectiveToolSurface: McpToolSurface,
) {
  if (
    serverOptions.destinationRegistry !== undefined &&
    serverOptions.controlPlane?.quotaAccountant !== undefined
  ) {
    throw new Error(
      'Control-plane quota dispatch wiring is not supported for destination-scoped MCP registration in this slice; use the non-destination write-safety boundary or omit quotaAccountant.',
    );
  }
  if (!serverOptions.controlPlane) return undefined;
  return createMcpControlPlaneIntegration({
    ...serverOptions.controlPlane,
    trustToolArgumentDestination:
      serverOptions.controlPlane.trustToolArgumentDestination ??
      serverOptions.destinationRegistry !== undefined,
    staticPolicyDigest: digestControlPlaneJson({
      writeSafetyPolicy: effectiveWriteSafetyPolicy,
      toolSurface: effectiveToolSurface,
    }),
    localDecisionForOperation: (operation) =>
      evaluateMcpDiscoveryWriteSafety(
        operation.operation,
        operation.action === undefined ? {} : { action: operation.action },
        effectiveWriteSafetyPolicy,
      ),
  });
}

export function createMcpServer(options?: McpServerOptions): McpServer {
  const serverOptions = options ?? {};
  const sapRequestSemaphore = resolveSapRequestSemaphore({
    ...(serverOptions.sapMaxConcurrentRequests !== undefined
      ? { serverOption: serverOptions.sapMaxConcurrentRequests }
      : {}),
    ...(serverOptions.sapRequestSemaphore
      ? { semaphore: serverOptions.sapRequestSemaphore }
      : {}),
    envValue: process.env.MCP_SAP_MAX_CONCURRENT_REQUESTS,
  });
  const server = new McpServer(
    { name: 'adt-mcp', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  const effectiveWriteSafetyPolicy = resolveServerWriteSafetyPolicy(
    serverOptions.writeSafetyPolicy,
  );
  const effectiveToolSurface = resolveMcpToolSurface(serverOptions.toolSurface);
  if (
    effectiveToolSurface === 'hyperfocused' &&
    serverOptions.destinationRegistry
  ) {
    throw new Error(
      'MCP tool surface hyperfocused does not support destination/scoped execution in this implementation slice; select facade, full, or both',
    );
  }
  validateMcpWriteSafetyPolicyForSurface(
    effectiveWriteSafetyPolicy,
    effectiveToolSurface,
  );
  const writeSafetyAudit = resolveMcpWriteSafetyAudit(
    serverOptions.writeSafetyAuditLogPath,
    serverOptions.requestIdentity,
  );
  const controlPlaneIntegration = createServerControlPlaneIntegration(
    serverOptions,
    effectiveWriteSafetyPolicy,
    effectiveToolSurface,
  );

  registerGuardedTools(
    server,
    createMcpToolContext(serverOptions, sapRequestSemaphore),
    {
      writeSafetyPolicy: effectiveWriteSafetyPolicy,
      writeSafetyAudit,
      accessControl: serverOptions,
      toolSurface: effectiveToolSurface,
      ...(serverOptions.toolCallAdmission
        ? { toolCallAdmission: serverOptions.toolCallAdmission }
        : {}),
      ...(controlPlaneIntegration ? { controlPlaneIntegration } : {}),
    },
  );

  return server;
}
