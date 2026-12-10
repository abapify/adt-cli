/**
 * @abapify/adt-mcp – MCP server for SAP ADT operations
 *
 * Re-exports the server factory so consumers can embed the MCP server
 * programmatically (e.g. in integration tests).
 */

export { createMcpServer, type McpServerOptions } from './lib/server';
export {
  MCP_CANONICAL_FACADE_TOOL_NAMES,
  MCP_TOOL_SURFACE_MODES,
  isMcpOperationServedBySurface,
  McpToolSurfaceConfigError,
  mcpSurfacesServingOperation,
  resolveMcpToolSurface,
  type McpToolSurface,
} from './lib/tool-surface';
export {
  MCP_WRITE_SAFETY_ENV,
  McpWriteSafetyConfigError,
  resolveMcpWriteSafetyPolicy,
  writeSafetyPolicyFromEnv,
} from './lib/write-safety-config';
export { validateMcpWriteSafetyPolicyForSurface } from './lib/write-safety-surface-validation';
export {
  DEFAULT_SAP_MAX_CONCURRENT_REQUESTS,
  SAP_MAX_CONCURRENT_REQUESTS_CEILING,
  resolveSapMaxConcurrentRequests,
  resolveSapRequestSemaphore,
  type SapMaxConcurrentRequestsConfigInput,
  type SapRequestSemaphoreConfigInput,
} from './lib/sap-concurrency';

export { registerTools } from './lib/tools/index';
/**
 * Canonical typed-first object resolution used by trusted server adapters.
 * The returned ADT URI is adapter-local and must never cross a public boundary.
 */
export { resolveObjectUri } from './lib/tools/utils.js';
export {
  MCP_TOOL_SCOPE_CATALOGUE,
  assertMcpToolIsClassified,
  isMcpToolAllowed,
  operationClassForMcpTool,
  type McpOperationClass,
  type McpRequestAccess,
  type McpDelegatedAccess,
  type McpToolScope,
} from './lib/tools/scope-catalogue.js';
export type { ConnectionParams, ToolContext } from './lib/types';
export type { SapSessionContext } from './lib/session/types';
export {
  createDestinationContextRegistry,
  type DestinationContext,
  type DestinationContextFactory,
  type DestinationContextRegistry,
  type DestinationContextRegistryOptions,
  type DestinationLease,
  type DestinationLeaseProvider,
  type RequestIdentity,
} from './lib/session/destination-registry.js';
export {
  createSessionRegistry,
  type SessionRegistry,
  type SessionRegistryOptions,
} from './lib/session/registry';
export {
  createHttpMcpHandler,
  DEFAULT_MAX_REQUEST_BODY_BYTES,
  MAX_REQUEST_BODY_BYTES_CEILING,
  resolveMaxRequestBodyBytes,
  startHttpServer,
  type HttpMcpHandler,
  type HttpServerOptions,
  type MaxRequestBodyBytesConfigInput,
  type RunningHttpServer,
} from './lib/http/server';
export {
  createMcpInvocationVerifier,
  parseDelegatedAssistantReadPolicy,
  parseScopedAdtInvocationPolicy,
  parseSafeExecutePolicy,
  type DelegatedAssistantReadPolicy,
  type ScopedAdtInvocationPolicy,
  type McpInvocationJsonValue,
  type McpInvocationVerifier,
  type McpInvocationVerifierOptions,
  type McpTrustedOperationClass,
  type SafeExecutePolicy,
  type TrustedMcpInvocationClaims,
} from './lib/http/invocation.js';
export {
  loadMultiSystemConfig,
  type MultiSystemConfig,
  type SystemEntry,
} from './lib/http/multi-system';
