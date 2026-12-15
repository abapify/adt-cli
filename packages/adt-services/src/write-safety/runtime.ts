/**
 * Runtime effective-correlation enforcement for write safety.
 *
 * Surface adapters own the exact pre-dispatch invocation. This module carries
 * that invocation through the active async execution and re-evaluates it with
 * the `corrNr` actually carried by a mutation request before the shared ADT
 * adapter dispatches that request.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { HttpRequestOptions } from '@abapify/adt-contracts';
import { registerAdtBeforeRequestHook } from '@abapify/adt-client';
import {
  recordWriteSafetyAuditDecision,
  type WriteSafetyAuditRuntimeContext,
} from './audit';
import { evaluateWriteSafetyPolicy } from './policy';
import { resolveWriteSafetyPolicy } from './policy-validation';
import type {
  WriteSafetyOperationInvocation,
  WriteSafetyPolicy,
  WriteSafetyPolicyDecision,
} from './policy-types';

export type WriteSafetyEffectiveInvocationEnforcer = (
  invocation: WriteSafetyOperationInvocation,
) => void;

export interface WriteSafetyRuntimeContext {
  readonly policy: WriteSafetyPolicy;
  readonly invocations: readonly WriteSafetyOperationInvocation[];
  /** Surface-owned correlation/audit metadata for pre-dispatch decisions. */
  readonly audit?: WriteSafetyAuditRuntimeContext;
  /**
   * Additional conjunctive enforcement evaluated with the effective transport
   * before mutation dispatch. Enforcers throw to deny the materialization.
   */
  readonly effectiveInvocationEnforcers?: readonly WriteSafetyEffectiveInvocationEnforcer[];
}

export interface WriteSafetyRuntimeScope {
  context?: WriteSafetyRuntimeContext;
}

const runtimeStorage = new AsyncLocalStorage<WriteSafetyRuntimeScope>();

/** Create an empty per-command/per-tool async scope. */
export function createWriteSafetyRuntimeScope(): WriteSafetyRuntimeScope {
  return {};
}

/** Run work inside one isolated write-safety async scope. */
export function runWithWriteSafetyRuntimeScope<T>(
  scope: WriteSafetyRuntimeScope,
  work: () => T,
): T {
  return runtimeStorage.run(scope, work);
}

function snapshotRuntimeContext(
  context: WriteSafetyRuntimeContext,
): WriteSafetyRuntimeContext {
  const invocations = Object.freeze(
    context.invocations.map((invocation) =>
      Object.freeze({
        ...invocation,
        ...(invocation.input
          ? { input: Object.freeze({ ...invocation.input }) }
          : {}),
      }),
    ),
  );
  const audit = context.audit
    ? Object.freeze({
        ...context.audit,
        ...(context.audit.principal
          ? { principal: Object.freeze({ ...context.audit.principal }) }
          : {}),
      })
    : undefined;
  return Object.freeze({
    policy: resolveWriteSafetyPolicy(context.policy),
    invocations,
    ...(audit ? { audit } : {}),
    ...(context.effectiveInvocationEnforcers
      ? {
          effectiveInvocationEnforcers: Object.freeze([
            ...context.effectiveInvocationEnforcers,
          ]),
        }
      : {}),
  });
}

/** Populate the current scope. Undefined clears stale enforcement metadata. */
export function setCurrentWriteSafetyRuntimeContext(
  context: WriteSafetyRuntimeContext | undefined,
): void {
  const scope = runtimeStorage.getStore();
  if (!scope) return;
  if (context) scope.context = snapshotRuntimeContext(context);
  else delete scope.context;
}

/** Current enforcement metadata, if a surface boundary activated it. */
export function currentWriteSafetyRuntimeContext():
  WriteSafetyRuntimeContext | undefined {
  return runtimeStorage.getStore()?.context;
}

/**
 * Denial thrown before a correlated mutation request is dispatched. The
 * message intentionally names only the canonical operation and shared policy
 * reason; it never includes object, transport, credential, or source values.
 */
export class WriteSafetyEffectiveTransportDenialError extends Error {
  override readonly name = 'WriteSafetyEffectiveTransportDenialError';

  constructor(
    readonly operation: string,
    readonly decision: WriteSafetyPolicyDecision,
  ) {
    super(
      `Write-safety policy denied operation '${operation}' before mutation dispatch (${decision.reasonCode}). ${decision.reason}`,
    );
  }
}

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function serializedQueryValues(value: unknown): string[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) {
    // appendQueryParams serializes every direct array member with String().
    // Nested arrays intentionally remain one wire value (`String(['A','B'])`).
    return value.flatMap((entry) =>
      entry === undefined ? [] : [String(entry)],
    );
  }
  return [String(value)];
}

function correlationsFromQueryObject(query: unknown): string[] {
  if (typeof query !== 'object') return [];
  if (query === null) return [];
  if (Array.isArray(query)) return [];
  const correlations: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (key.toLowerCase() !== 'corrnr') continue;
    correlations.push(...serializedQueryValues(value));
  }
  return correlations;
}

function correlationsFromUrl(urlText: string): string[] {
  try {
    const url = new URL(urlText, 'https://write-safety.invalid');
    const correlations: string[] = [];
    for (const key of new Set(url.searchParams.keys())) {
      if (key.toLowerCase() !== 'corrnr') continue;
      correlations.push(...url.searchParams.getAll(key));
    }
    return correlations;
  } catch {
    // Leave URL validation to the adapter; this guard must not invent input.
    return [];
  }
}

/** Extract every correlation serialized for the pending request. */
export function writeSafetyRequestCorrelations(
  options: Pick<HttpRequestOptions, 'url' | 'query'>,
): readonly string[] {
  return [
    ...new Set([
      ...correlationsFromQueryObject(options.query),
      ...correlationsFromUrl(options.url),
    ]),
  ];
}

const effectiveAuditKeys = new WeakMap<
  WriteSafetyRuntimeContext,
  Set<string>
>();

function effectiveAuditKey(
  invocation: WriteSafetyOperationInvocation,
  decision: WriteSafetyPolicyDecision,
): string {
  // Canonical tuple encoding avoids collisions between adjacent string fields.
  return JSON.stringify([
    invocation.surface,
    invocation.operation,
    invocation.action ?? null,
    invocation.objectType ?? null,
    invocation.objectName ?? null,
    invocation.packageName ?? null,
    invocation.transportRequest ?? null,
    decision.decision,
    decision.reasonCode,
    decision.effectiveRiskClasses,
    decision.unknownOperation,
    decision.inputDependent,
    decision.mutationSuppressed,
  ]);
}

function shouldAuditEffectiveEvaluation(
  context: WriteSafetyRuntimeContext,
  invocation: WriteSafetyOperationInvocation,
  decision: WriteSafetyPolicyDecision,
): { audit?: WriteSafetyAuditRuntimeContext; key?: string } {
  const audit = context.audit;
  if (!audit?.sink) return {};
  const key = effectiveAuditKey(invocation, decision);
  const keys = effectiveAuditKeys.get(context) ?? new Set<string>();
  effectiveAuditKeys.set(context, keys);
  if (keys.has(key)) return {};
  return { audit, key };
}

function markEffectiveEvaluationAudited(
  context: WriteSafetyRuntimeContext,
  key: string | undefined,
): void {
  if (!key) return;
  effectiveAuditKeys.get(context)?.add(key);
}

function effectiveDecision(
  context: WriteSafetyRuntimeContext,
  effectiveTransport: string,
):
  | {
      invocation: WriteSafetyOperationInvocation;
      decision: WriteSafetyPolicyDecision;
    }
  | undefined {
  // Some adapters intentionally expand one tool invocation into several exact
  // spellings (for example aliases or transport lists). The mutation must
  // satisfy every exact spelling, just as the pre-dispatch interception does.
  // Each evaluated pre-dispatch decision is audited before its outcome is
  // applied; an audit failure for an allowed materialized mutation therefore
  // fails closed before dispatch, while a denial remains a denial.
  for (const invocation of context.invocations) {
    const effectiveInvocation = {
      ...invocation,
      transportRequest: effectiveTransport,
    };
    const decision = evaluateWriteSafetyPolicy(
      effectiveInvocation,
      context.policy,
      { mutationMaterialized: true },
    );
    const auditSelection = shouldAuditEffectiveEvaluation(
      context,
      effectiveInvocation,
      decision,
    );
    if (auditSelection.audit) {
      recordWriteSafetyAuditDecision({
        invocation: effectiveInvocation,
        decision,
        evaluationPoint: 'effective-transport',
        audit: auditSelection.audit,
      });
      markEffectiveEvaluationAudited(context, auditSelection.key);
    }
    if (decision.decision === 'deny') {
      return { invocation: effectiveInvocation, decision };
    }
    for (const enforcer of context.effectiveInvocationEnforcers ?? []) {
      enforcer(effectiveInvocation);
    }
  }
  return undefined;
}

/**
 * Pre-dispatch request interceptor for the shared ADT adapter. It is inert
 * unless a CLI/MCP write-safety boundary activated a runtime scope. Only
 * mutation-shaped requests carrying `corrNr` are re-evaluated; the initial
 * surface boundary remains responsible for all other pre-dispatch behavior.
 */
export function writeSafetyEffectiveTransportRequestInterceptor(
  options: HttpRequestOptions,
): HttpRequestOptions {
  const context = currentWriteSafetyRuntimeContext();
  if (!context) return options;
  if (!MUTATION_METHODS.has(options.method.toUpperCase())) return options;

  const effectiveTransports = writeSafetyRequestCorrelations(options);
  if (effectiveTransports.length === 0) return options;

  // Duplicate or mixed-case parameters are ambiguous wire input. Evaluate
  // every distinct serialized value conjunctively rather than trusting the
  // server-side duplicate-parameter interpretation.
  for (const effectiveTransport of effectiveTransports) {
    const evaluated = effectiveDecision(context, effectiveTransport);
    if (!evaluated) continue;
    throw new WriteSafetyEffectiveTransportDenialError(
      evaluated.invocation.operation,
      evaluated.decision,
    );
  }
  return options;
}

// Register at module load rather than client construction. The hook itself is
// inert outside an async write-safety scope, and global registration keeps the
// shared transport seam effective for deployment-supplied clients that are
// still built through the shared client or adapter factory.
registerAdtBeforeRequestHook((options) => {
  writeSafetyEffectiveTransportRequestInterceptor(options);
});
