/**
 * Thin MCP adapter for optional control-plane runtime authority and dynamic
 * discovery reduction. The adapter composes existing write-safety/scope seams;
 * it does not implement a parallel write-policy engine.
 */

import {
  ControlPlaneDiscoveryProjectionCache,
  ControlPlaneEffectiveAuthorityDenialError,
  createControlPlaneDiscoveryProjection,
  evaluateControlPlaneOperationAuthority,
  type ControlPlaneAuditCapture,
  type ControlPlaneAuditCaptureEvidence,
  type ControlPlaneAuthorizationSnapshot,
  type ControlPlaneBundleRuntime,
  type ControlPlaneDeploymentContext,
  type ControlPlaneDiscoveryDestinationScopeState,
  type ControlPlaneExactOperationRef,
  type ControlPlaneQuotaAccountant,
  type ControlPlaneQuotaDecision,
  type ControlPlaneTrustedPrincipalEvidence,
  type WriteSafetyEffectiveInvocationEnforcer,
} from '@abapify/adt-services';
import {
  inputSchemaWithActionEnum,
  readActionSchemaProjection,
} from './action-schema-projection';
import { parseHyperfocusedAction } from './hyperfocused-actions';
import type { McpRequestAccess } from './scope-catalogue';
import {
  writeSafetyFixedInputForMcpTool,
  writeSafetyInvocationsForMcpTool,
} from './write-safety';

type McpToolExtra = { sessionId?: string };
type ToolArguments = Readonly<Record<string, unknown>>;

export interface McpControlPlaneToolListEntryLike {
  readonly name: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface McpControlPlaneIntegrationOptions {
  readonly runtime: ControlPlaneBundleRuntime;
  readonly runtimeSurface: 'mcp_stdio' | 'mcp_http';
  readonly staticPolicyDigest: string;
  readonly environmentClass?: ControlPlaneDeploymentContext['environmentClass'];
  /** Transport-owned trusted evidence resolver. Tool arguments are never passed to it. */
  readonly requestPrincipalEvidence?: (
    extra: McpToolExtra,
  ) => ControlPlaneTrustedPrincipalEvidence | undefined;
  /**
   * Set only when the transport/scope layer validates the destination argument
   * against trusted destination keys before dispatch. Otherwise the argument
   * is caller-controlled input and cannot satisfy positive destination scope.
   */
  readonly trustToolArgumentDestination?: boolean;
  /** Existing local write-safety decision used to keep discovery narrowing-only. */
  readonly localDecisionForOperation?: (
    operation: ControlPlaneExactOperationRef,
  ) => { readonly decision: 'allow' | 'deny'; readonly reasonCode?: string };
  readonly projectionCache?: ControlPlaneDiscoveryProjectionCache;
  /**
   * Optional invocation-dispatch quota accountant. This slice wires only the
   * dispatch boundary that can share one immutable snapshot truthfully; it
   * does not pretend mutation finalization or SAP network-start production
   * wiring exists in MCP.
   */
  readonly quotaAccountant?: ControlPlaneQuotaAccountant;
  /** Optional best-effort audit seam passed to real dynamic-pruning projection generation. No central collector is implied. */
  readonly auditCapture?: ControlPlaneAuditCapture;
}

type McpControlPlaneInterceptionResult =
  | {
      isError: true;
      content: [{ type: 'text'; text: string }];
    }
  | undefined;

interface McpControlPlaneInvocationInput {
  readonly name: string;
  readonly toolArguments: ToolArguments;
  readonly extra: McpToolExtra;
}

export interface McpControlPlanePreparedInvocation {
  readonly admitDispatch: () => Promise<McpControlPlaneInterceptionResult>;
  readonly interceptDirectCall: () => McpControlPlaneInterceptionResult;
  readonly effectiveInvocationEnforcers: readonly WriteSafetyEffectiveInvocationEnforcer[];
}

export interface McpControlPlaneIntegration {
  readonly prepareInvocation: (
    input: McpControlPlaneInvocationInput,
  ) => McpControlPlanePreparedInvocation;
  readonly interceptDirectCall: (
    input: McpControlPlaneInvocationInput,
  ) => McpControlPlaneInterceptionResult;
  readonly effectiveInvocationEnforcers: (
    input: McpControlPlaneInvocationInput,
  ) => readonly WriteSafetyEffectiveInvocationEnforcer[];
  readonly projectToolListEntries: <
    Entry extends McpControlPlaneToolListEntryLike,
  >(
    entries: readonly Entry[],
    extra: McpToolExtra,
    destinationScopeState?: ControlPlaneDiscoveryDestinationScopeState,
  ) => Entry[];
  /** Bounded recent projection-capture evidence, including explicit failures. */
  readonly auditCaptureEvidence: () => readonly ControlPlaneAuditCaptureEvidence[];
}

function controlPlaneDenialResult(reasonCode: string): {
  isError: true;
  content: [{ type: 'text'; text: string }];
} {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            error: {
              code: 'CONTROL_PLANE_AUTHORITY_DENIED',
              message:
                'Control-plane effective authority denied this invocation.',
            },
            controlPlane: {
              decision: 'deny',
              reasonCode,
            },
          },
          null,
          2,
        ),
      },
    ],
  };
}

function controlPlaneQuotaDenialResult(decision: ControlPlaneQuotaDecision): {
  isError: true;
  content: [{ type: 'text'; text: string }];
} {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            error: {
              code: 'CONTROL_PLANE_QUOTA_DENIED',
              message: 'Control-plane quota denied this invocation dispatch.',
            },
            controlPlane: {
              decision: decision.decision,
              reasonCode: decision.reasonCode,
            },
          },
          null,
          2,
        ),
      },
    ],
  };
}

function sortedStrings(
  values: readonly string[] | undefined,
): readonly string[] {
  return [...(values ?? [])].sort((left, right) => {
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  });
}

/** Canonical non-secret destination/scope state used only as projection input. */
export function controlPlaneMcpAccessScopeState(
  access: McpRequestAccess | undefined,
): ControlPlaneDiscoveryDestinationScopeState {
  return {
    classes: sortedStrings(access?.classes),
    destinationKeys: sortedStrings(access?.destinationKeys),
    scopedOperationClass: access?.scoped?.operationClass ?? null,
    scopedToolNames: sortedStrings(access?.scoped?.toolNames),
    safeExecuteOperationId:
      access?.scoped?.safeExecutePolicy?.operationId ?? null,
  };
}

function exactRef(
  operation: string,
  action?: string,
): ControlPlaneExactOperationRef {
  return {
    surface: 'mcp',
    operation,
    ...(action === undefined ? {} : { action }),
  };
}

function canonicalFixedInputForOperation(
  operation: ControlPlaneExactOperationRef,
): Readonly<Record<string, unknown>> | undefined {
  const toolArguments =
    operation.action === undefined ? {} : { action: operation.action };
  return writeSafetyFixedInputForMcpTool(operation.operation, toolArguments);
}

function projectHyperfocusedEntry<
  Entry extends McpControlPlaneToolListEntryLike,
>(
  entry: Entry,
  isVisible: (operation: ControlPlaneExactOperationRef) => boolean,
): Entry | undefined {
  const properties =
    entry.inputSchema.properties &&
    typeof entry.inputSchema.properties === 'object' &&
    !Array.isArray(entry.inputSchema.properties)
      ? (entry.inputSchema.properties as Record<string, unknown>)
      : undefined;
  const actionSchema =
    properties?.action &&
    typeof properties.action === 'object' &&
    !Array.isArray(properties.action)
      ? (properties.action as Record<string, unknown>)
      : undefined;
  const actionEnum = actionSchema?.enum;
  if (
    !properties ||
    !actionSchema ||
    !Array.isArray(actionEnum) ||
    !actionEnum.every((action) => typeof action === 'string')
  ) {
    return entry;
  }
  const survivingActions = actionEnum.filter((qualifiedAction) => {
    const identity = parseHyperfocusedAction(qualifiedAction);
    if (!identity) return true;
    return isVisible(exactRef(identity.operation, identity.action));
  });
  if (survivingActions.length === actionEnum.length) return entry;
  if (survivingActions.length === 0) return undefined;
  return {
    ...entry,
    inputSchema: {
      ...entry.inputSchema,
      properties: {
        ...properties,
        action: { ...actionSchema, enum: survivingActions },
      },
    },
  };
}

function projectEntry<Entry extends McpControlPlaneToolListEntryLike>(
  entry: Entry,
  isVisible: (operation: ControlPlaneExactOperationRef) => boolean,
): Entry | undefined {
  if (entry.name === 'sap') {
    return projectHyperfocusedEntry(entry, isVisible);
  }
  const actionProjection = readActionSchemaProjection(
    entry.name,
    entry.inputSchema,
  );
  if (!actionProjection) {
    return isVisible(exactRef(entry.name)) ? entry : undefined;
  }
  const survivingActions = actionProjection.actionEnum.filter((action) =>
    isVisible(exactRef(entry.name, action)),
  );
  if (survivingActions.length === actionProjection.actionEnum.length) {
    return entry;
  }
  if (survivingActions.length === 0) return undefined;
  return {
    ...entry,
    inputSchema: inputSchemaWithActionEnum(
      entry.inputSchema,
      actionProjection,
      survivingActions,
    ),
  };
}

export function createMcpControlPlaneIntegration(
  options: McpControlPlaneIntegrationOptions,
): McpControlPlaneIntegration {
  const cache =
    options.projectionCache ?? new ControlPlaneDiscoveryProjectionCache();
  const recentAuditCaptureEvidence: ControlPlaneAuditCaptureEvidence[] = [];
  const rememberAuditCaptureEvidence = (
    evidence: readonly ControlPlaneAuditCaptureEvidence[] | undefined,
  ): void => {
    if (!evidence) return;
    recentAuditCaptureEvidence.push(...evidence);
    if (recentAuditCaptureEvidence.length > 64) {
      recentAuditCaptureEvidence.splice(
        0,
        recentAuditCaptureEvidence.length - 64,
      );
    }
  };

  const snapshotFor = (
    extra: McpToolExtra,
  ): ControlPlaneAuthorizationSnapshot => {
    let evidence: ControlPlaneTrustedPrincipalEvidence | undefined;
    try {
      evidence = options.requestPrincipalEvidence?.(extra);
    } catch {
      evidence = undefined;
    }
    try {
      return options.runtime.createAuthorizationSnapshot({
        ...(evidence ? { trustedPrincipalEvidence: evidence } : {}),
      });
    } catch (error) {
      if (!evidence) throw error;
      // Malformed evidence must never become privilege. Falling back to the
      // explicit anonymous bucket preserves local reads while removing all
      // role-dependent authority.
      return options.runtime.createAuthorizationSnapshot({});
    }
  };

  const projectionFor = (
    snapshot: ControlPlaneAuthorizationSnapshot,
    destinationScopeState:
      ControlPlaneDiscoveryDestinationScopeState | undefined,
  ) =>
    createControlPlaneDiscoveryProjection({
      snapshot,
      cache,
      ...(options.auditCapture ? { auditCapture: options.auditCapture } : {}),
      now: snapshot.createdAt,
      canonicalInputs: {
        runtimeSurface: options.runtimeSurface,
        staticPolicyDigest: options.staticPolicyDigest,
        ...(destinationScopeState === undefined
          ? {}
          : { destinationScopeState }),
        ...(options.environmentClass
          ? { environmentClass: options.environmentClass }
          : {}),
      },
      ...(options.localDecisionForOperation
        ? { localDecisionForOperation: options.localDecisionForOperation }
        : {}),
      inputForOperation: canonicalFixedInputForOperation,
    });

  const unavailableEnforcers =
    (): readonly WriteSafetyEffectiveInvocationEnforcer[] => [
      (invocation) => {
        throw new ControlPlaneEffectiveAuthorityDenialError(
          invocation.operation,
          'CONTROL_PLANE_RUNTIME_UNAVAILABLE',
        );
      },
    ];

  const prepareInvocation = ({
    name,
    toolArguments,
    extra,
  }: McpControlPlaneInvocationInput): McpControlPlanePreparedInvocation => {
    let snapshot: ControlPlaneAuthorizationSnapshot;
    let invocations: ReturnType<typeof writeSafetyInvocationsForMcpTool>;
    try {
      // One immutable authorization snapshot binds every control-plane check
      // belonging to this invocation, including checks separated by awaited
      // write-safety admission.
      snapshot = snapshotFor(extra);
      invocations = writeSafetyInvocationsForMcpTool(name, toolArguments);
    } catch {
      return {
        admitDispatch: async () =>
          controlPlaneDenialResult('CONTROL_PLANE_RUNTIME_UNAVAILABLE'),
        interceptDirectCall: () =>
          controlPlaneDenialResult('CONTROL_PLANE_RUNTIME_UNAVAILABLE'),
        effectiveInvocationEnforcers: unavailableEnforcers(),
      };
    }
    const destinationRef =
      options.trustToolArgumentDestination === true &&
      typeof toolArguments.destination === 'string'
        ? toolArguments.destination
        : undefined;
    const contextFor = (
      invocation: (typeof invocations)[number],
    ): Parameters<
      typeof evaluateControlPlaneOperationAuthority
    >[0]['context'] => ({
      invocation,
      ...(destinationRef === undefined ? {} : { destinationRef }),
    });
    return {
      admitDispatch: async () => {
        if (!options.quotaAccountant) return undefined;
        try {
          const decision =
            await options.quotaAccountant.admitInvocationDispatch({
              snapshot,
              runtimeSurface: options.runtimeSurface,
              invocationEvidence: { invocations },
            });
          return decision.decision === 'deny'
            ? controlPlaneQuotaDenialResult(decision)
            : undefined;
        } catch {
          // Quota admission is fail-closed at this mutation-capable boundary;
          // adapter bugs must not become silent allowance.
          return controlPlaneDenialResult('CONTROL_PLANE_RUNTIME_UNAVAILABLE');
        }
      },
      interceptDirectCall: () => {
        try {
          for (const invocation of invocations) {
            const authority = evaluateControlPlaneOperationAuthority({
              context: contextFor(invocation),
              // This hook runs only after existing write-safety/scope admission
              // has passed; the value is evidence of that composition order,
              // not a second write-policy evaluation.
              localDecision: { decision: 'allow' },
              snapshot,
              now: options.runtime.currentTime(),
            });
            if (authority.decision === 'deny') {
              return controlPlaneDenialResult(authority.reasonCode);
            }
          }
          return undefined;
        } catch {
          return controlPlaneDenialResult('CONTROL_PLANE_RUNTIME_UNAVAILABLE');
        }
      },
      effectiveInvocationEnforcers: [
        (invocation) => {
          let authority: ReturnType<
            typeof evaluateControlPlaneOperationAuthority
          >;
          try {
            authority = evaluateControlPlaneOperationAuthority({
              context: contextFor(invocation),
              // Effective enforcement runs only after the write-safety
              // effective transport policy allows this exact materialization.
              localDecision: { decision: 'allow' },
              snapshot,
              now: options.runtime.currentTime(),
            });
          } catch {
            throw new ControlPlaneEffectiveAuthorityDenialError(
              invocation.operation,
              'CONTROL_PLANE_RUNTIME_UNAVAILABLE',
            );
          }
          if (authority.decision === 'deny') {
            throw new ControlPlaneEffectiveAuthorityDenialError(
              invocation.operation,
              authority.reasonCode,
            );
          }
        },
      ],
    };
  };

  return {
    prepareInvocation,
    effectiveInvocationEnforcers(input) {
      return prepareInvocation(input).effectiveInvocationEnforcers;
    },

    interceptDirectCall(input) {
      return prepareInvocation(input).interceptDirectCall();
    },

    projectToolListEntries(entries, extra, destinationScopeState) {
      const snapshot = snapshotFor(extra);
      const projection = projectionFor(snapshot, destinationScopeState);
      rememberAuditCaptureEvidence(projection.auditCapture);
      return entries.flatMap((entry) => {
        const projected = projectEntry(entry, projection.isVisible);
        return projected ? [projected] : [];
      });
    },

    auditCaptureEvidence() {
      return Object.freeze([...recentAuditCaptureEvidence]);
    },
  };
}
