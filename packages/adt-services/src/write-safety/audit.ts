/**
 * Local structured audit contract for write-safety decisions.
 *
 * The contract is deliberately narrow: events are assembled from evaluator
 * metadata and exact audit-subject context only. Raw invocation input, source
 * code, credentials, headers, URLs, and SAP response payloads are not part of
 * the contract and therefore are not redacted after the fact.
 */

import { isAbsolute } from 'node:path';
import type {
  WriteSafetyOperationInvocation,
  WriteSafetyPolicyDecision,
} from './policy-types';
import type { WriteSafetySurface, WriteSafetyRiskClass } from './types';

export const WRITE_SAFETY_AUDIT_SCHEMA_VERSION = 'write-safety-audit/v1';
export const WRITE_SAFETY_AUDIT_LOG_ENV = 'ADT_WRITE_SAFETY_AUDIT_LOG';
export const WRITE_SAFETY_AUDIT_STRING_FIELD_MAX_LENGTH = 256;

export type WriteSafetyAuditEvaluationPoint = 'surface' | 'effective-transport';

export interface WriteSafetyAuditPrincipal {
  readonly kind: 'trusted-transport' | 'connection-username' | 'unknown';
  /** Principal or connection username when genuinely known. */
  readonly id?: string;
  /** Trusted agent metadata when the transport identity hook provides it. */
  readonly agentId?: string;
}

export interface WriteSafetyAuditEvent {
  readonly schemaVersion: typeof WRITE_SAFETY_AUDIT_SCHEMA_VERSION;
  readonly timestamp: string;
  readonly correlationId: string;
  readonly surface: WriteSafetySurface;
  readonly operation: string;
  readonly action?: string;
  readonly decision: 'allow' | 'deny';
  readonly reasonCode: string;
  readonly reason: string;
  readonly policyVersion: string;
  readonly evaluationPoint: WriteSafetyAuditEvaluationPoint;
  readonly objectType?: string;
  readonly objectName?: string;
  readonly packageName?: string;
  readonly transportRequest?: string;
  readonly inventoryEntryId?: string;
  readonly effectiveRiskClasses: readonly WriteSafetyRiskClass[];
  readonly unknownOperation: boolean;
  readonly inputDependent: boolean;
  readonly mutationSuppressed: boolean;
  readonly principal?: WriteSafetyAuditPrincipal;
}

/** Minimal synchronous sink interface used by enforcement seams. */
export interface WriteSafetyAuditSink {
  append(event: WriteSafetyAuditEvent): void;
}

/** Runtime audit metadata propagated from one surface invocation. */
export interface WriteSafetyAuditRuntimeContext {
  readonly correlationId: string;
  readonly sink?: WriteSafetyAuditSink;
  readonly principal?: WriteSafetyAuditPrincipal;
}

export class WriteSafetyAuditConfigError extends Error {
  override readonly name = 'WriteSafetyAuditConfigError';
}

/**
 * Bounded fail-closed audit error. It intentionally does not include the
 * audit path, object metadata, transport value, invocation input, or the
 * underlying filesystem error text because surfaces may present it to users.
 */
export class WriteSafetyAuditError extends Error {
  override readonly name = 'WriteSafetyAuditError';

  constructor(
    message = 'Write-safety audit event could not be written; failing closed before mutation dispatch.',
  ) {
    super(message);
  }
}

function validateAuditPath(path: string, source: string): string {
  const trimmed = path.trim();
  if (trimmed === '') {
    throw new WriteSafetyAuditConfigError(
      `${source} must not be empty when write-safety audit logging is configured`,
    );
  }
  if (!isAbsolute(trimmed)) {
    throw new WriteSafetyAuditConfigError(
      `${source} must be an absolute file path`,
    );
  }
  return trimmed;
}

/**
 * Resolve the shared audit path. An explicitly supplied value (including an
 * invalid empty string) takes precedence over the environment; undefined means
 * no explicit override and falls back to `ADT_WRITE_SAFETY_AUDIT_LOG`.
 */
export function resolveWriteSafetyAuditLogPath(
  options: {
    explicitPath?: string;
    env?: Readonly<Record<string, string | undefined>>;
  } = {},
): string | undefined {
  if (options.explicitPath !== undefined) {
    return validateAuditPath(options.explicitPath, 'writeSafetyAuditLogPath');
  }
  const env = options.env ?? process.env;
  const configured = env[WRITE_SAFETY_AUDIT_LOG_ENV];
  if (configured === undefined) return undefined;
  return validateAuditPath(configured, WRITE_SAFETY_AUDIT_LOG_ENV);
}

type MutablePartialAuditEvent = {
  -readonly [K in keyof WriteSafetyAuditEvent]?: WriteSafetyAuditEvent[K];
};

function boundedAuditString(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (value.trim() === '') return undefined;
  if (value.length > WRITE_SAFETY_AUDIT_STRING_FIELD_MAX_LENGTH) {
    return undefined;
  }
  return value;
}

function invocationAuditFields(
  invocation: WriteSafetyOperationInvocation,
): MutablePartialAuditEvent {
  const action = boundedAuditString(invocation.action);
  const objectType = boundedAuditString(invocation.objectType);
  const objectName = boundedAuditString(invocation.objectName);
  const packageName = boundedAuditString(invocation.packageName);
  const transportRequest = boundedAuditString(invocation.transportRequest);
  return {
    ...(action ? { action } : {}),
    ...(objectType ? { objectType } : {}),
    ...(objectName ? { objectName } : {}),
    ...(packageName ? { packageName } : {}),
    ...(transportRequest ? { transportRequest } : {}),
  };
}

function principalAuditField(
  principal: WriteSafetyAuditPrincipal | undefined,
): Partial<WriteSafetyAuditEvent> {
  if (!principal) return {};
  if (principal.kind === 'unknown') {
    return { principal: { kind: 'unknown' } };
  }
  const id = boundedAuditString(principal.id);
  if (principal.id !== undefined && id === undefined) return {};
  const agentId = boundedAuditString(principal.agentId);
  return {
    principal: {
      kind: principal.kind,
      ...(id ? { id } : {}),
      ...(agentId ? { agentId } : {}),
    },
  };
}

/** Build the bounded audit event without copying invocation input. */
export function writeSafetyAuditEventForDecision(input: {
  invocation: WriteSafetyOperationInvocation;
  decision: WriteSafetyPolicyDecision;
  evaluationPoint: WriteSafetyAuditEvaluationPoint;
  correlationId: string;
  principal?: WriteSafetyAuditPrincipal;
  now?: Date;
}): WriteSafetyAuditEvent {
  const { invocation, decision } = input;
  return {
    schemaVersion: WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
    timestamp: (input.now ?? new Date()).toISOString(),
    correlationId: input.correlationId,
    surface: invocation.surface,
    operation: invocation.operation,
    ...invocationAuditFields(invocation),
    decision: decision.decision,
    reasonCode: decision.reasonCode,
    reason: decision.reason,
    policyVersion: decision.policyVersion,
    evaluationPoint: input.evaluationPoint,
    ...(decision.matchedEntry?.id
      ? { inventoryEntryId: decision.matchedEntry.id }
      : {}),
    effectiveRiskClasses: decision.effectiveRiskClasses,
    unknownOperation: decision.unknownOperation,
    inputDependent: decision.inputDependent,
    mutationSuppressed: decision.mutationSuppressed,
    ...principalAuditField(input.principal),
  };
}

function hasMutationRisk(decision: WriteSafetyPolicyDecision): boolean {
  return decision.effectiveRiskClasses.some(
    (riskClass) => riskClass !== 'read',
  );
}

function hasAmbiguousOutcome(decision: WriteSafetyPolicyDecision): boolean {
  return (
    decision.unknownOperation ||
    decision.inputDependent ||
    decision.mutationSuppressed
  );
}

/**
 * Security-relevant audit selection. Denies are always evidence. Allows are
 * evidence when mutation-relevant or when unknown/input-dependent behavior
 * makes the read-only classification ambiguous. Ordinary unambiguous read-only
 * allows are intentionally excluded to avoid turning the sink into a read log.
 */
export function shouldAuditWriteSafetyDecision(
  decision: WriteSafetyPolicyDecision,
): boolean {
  if (decision.decision === 'deny') return true;
  return hasMutationRisk(decision) || hasAmbiguousOutcome(decision);
}

export type WriteSafetyAuditRecordStatus =
  'disabled' | 'not-selected' | 'written' | 'deny-audit-failed';

export interface WriteSafetyAuditRecordResult {
  readonly status: WriteSafetyAuditRecordStatus;
  readonly event?: WriteSafetyAuditEvent;
  readonly error?: WriteSafetyAuditError;
}

interface AuditDecisionRecordInput {
  readonly invocation: WriteSafetyOperationInvocation;
  readonly decision: WriteSafetyPolicyDecision;
  readonly evaluationPoint: WriteSafetyAuditEvaluationPoint;
  readonly audit?: WriteSafetyAuditRuntimeContext;
}

function auditEventForInput(
  input: AuditDecisionRecordInput & {
    audit: WriteSafetyAuditRuntimeContext;
  },
): WriteSafetyAuditEvent {
  return writeSafetyAuditEventForDecision({
    invocation: input.invocation,
    decision: input.decision,
    evaluationPoint: input.evaluationPoint,
    correlationId: input.audit.correlationId,
    ...(input.audit.principal ? { principal: input.audit.principal } : {}),
  });
}

function appendAuditEvent(
  sink: WriteSafetyAuditSink,
  event: WriteSafetyAuditEvent,
  decision: WriteSafetyPolicyDecision,
): WriteSafetyAuditRecordResult {
  try {
    sink.append(event);
    return { status: 'written', event };
  } catch {
    const error = new WriteSafetyAuditError();
    if (decision.decision === 'allow') throw error;
    return { status: 'deny-audit-failed', event, error };
  }
}

/**
 * Synchronously record one decision with precise failure semantics.
 *
 * - selected allows throw `WriteSafetyAuditError` before the mutation path can
 *   continue;
 * - selected denies return `deny-audit-failed` so the original deny remains
 *   authoritative;
 * - unselected ordinary reads never touch the optional sink.
 */
export function recordWriteSafetyAuditDecision(
  input: AuditDecisionRecordInput,
): WriteSafetyAuditRecordResult {
  if (!input.audit?.sink) return { status: 'disabled' };
  if (!shouldAuditWriteSafetyDecision(input.decision)) {
    return { status: 'not-selected' };
  }

  const auditedInput = { ...input, audit: input.audit };
  const event = auditEventForInput(auditedInput);
  return appendAuditEvent(input.audit.sink, event, input.decision);
}
