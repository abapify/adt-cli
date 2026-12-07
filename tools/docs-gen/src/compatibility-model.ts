/**
 * Shared compatibility matrix model and small support-cell helpers.
 */

import {
  LIFECYCLE_OPERATIONS,
  type LifecycleOperation,
  type TypedObjectCapability,
} from './compatibility-capabilities';

export const COMPATIBILITY_MATRIX_SCHEMA_VERSION = 'compatibility-matrix/v1';

export const SUPPORT_STATES = [
  'native',
  'generic-fallback',
  'source-backed-only',
  'unsupported',
  'unknown',
] as const;

export type SupportState = (typeof SUPPORT_STATES)[number];

export const EVIDENCE_LEVELS = [
  'none',
  'source',
  'fixture',
  'mock',
  'live',
] as const;

export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

export const SURFACES = ['cli', 'mcp', 'sdk', 'rest', 'tui'] as const;

export interface MatrixEvidenceRef {
  readonly file: string;
  readonly symbol: string;
  readonly note?: string;
}

export interface OperationSupport {
  readonly state: SupportState;
  readonly evidence: readonly EvidenceLevel[];
  readonly summary: string;
  readonly refs: readonly MatrixEvidenceRef[];
}

export type LifecycleSupport = Record<LifecycleOperation, OperationSupport>;

export interface AdkRegistrationFact {
  readonly adtType: string;
  readonly kind: string;
  readonly constructor: string;
  readonly endpoint?: string;
  readonly file: string;
  readonly modelClassFound: boolean;
}

export interface AffEvidence {
  readonly type: string;
  readonly support: string;
  readonly handler: string;
  readonly schemaVersions: readonly number[];
  readonly upstreamExamples: number;
  readonly companions: number;
  readonly companionKinds: readonly string[];
  readonly roundtrip?: {
    readonly status: string;
    readonly passed: number;
    readonly total: number;
    readonly failures: readonly string[];
  };
  readonly evidence: readonly EvidenceLevel[];
  readonly boundary: string;
}

export interface CompatibilityRow {
  readonly objectType: string;
  readonly adtTypes: readonly string[];
  readonly affTypes: readonly string[];
  readonly adk: {
    readonly registered: boolean;
    readonly registrations: readonly AdkRegistrationFact[];
    readonly boundary: string;
  };
  readonly lifecycle: {
    readonly cli: LifecycleSupport;
    readonly mcp: LifecycleSupport;
    readonly sdk: LifecycleSupport;
    readonly rest: LifecycleSupport;
    readonly tui: LifecycleSupport;
  };
  readonly fileFormat: {
    readonly aff?: AffEvidence;
  };
}

export interface CompatibilityMatrix {
  readonly schemaVersion: typeof COMPATIBILITY_MATRIX_SCHEMA_VERSION;
  readonly generatedBy: string;
  readonly contentDigest: string;
  readonly methodology: {
    readonly supportStates: Record<SupportState, string>;
    readonly evidenceLevels: Record<EvidenceLevel, string>;
    readonly operations: readonly LifecycleOperation[];
    readonly surfaces: readonly ['cli', 'mcp', 'sdk', 'rest', 'tui'];
    readonly rowUniverse: string;
    readonly evidenceBoundary: readonly string[];
  };
  readonly liveEvidence: {
    readonly status: 'absent-not-validated';
    readonly statement: string;
  };
  readonly inputs: {
    readonly aff?: {
      readonly schemaVersion?: string;
      readonly generatedBy?: string;
      readonly submodulePin?: string;
      readonly total: number;
      readonly covered: number;
    };
  };
  readonly rows: readonly CompatibilityRow[];
}

export interface AffCoverageRow {
  readonly type: string;
  readonly versions?: readonly number[];
  readonly examples?: number;
  readonly companions?: number;
  readonly companionKinds?: readonly string[];
  readonly handler?: string;
  readonly support?: string;
  readonly roundtripValidation?: {
    readonly status?: string;
    readonly passed?: number;
    readonly total?: number;
    readonly failures?: readonly string[];
  };
}

export interface AffCoverageReport {
  readonly schemaVersion?: string;
  readonly generatedBy?: string;
  readonly submodulePin?: string;
  readonly rows?: readonly AffCoverageRow[];
  readonly total?: number;
  readonly covered?: number;
}

export interface SupportSpec {
  readonly state: SupportState;
  readonly summary: string;
  readonly evidence?: readonly EvidenceLevel[];
  readonly refs?: readonly MatrixEvidenceRef[];
}

export function supportCell(spec: SupportSpec): OperationSupport {
  return {
    state: spec.state,
    evidence:
      spec.evidence ??
      (spec.state === 'unsupported' || spec.state === 'unknown'
        ? ['none']
        : ['source']),
    summary: spec.summary,
    refs: spec.refs ?? [],
  };
}

export function lifecycleSupport(
  build: (operation: LifecycleOperation) => OperationSupport,
): LifecycleSupport {
  return Object.fromEntries(
    LIFECYCLE_OPERATIONS.map((operation) => [operation, build(operation)]),
  ) as LifecycleSupport;
}

export function unsupportedSupport(spec: {
  readonly summary: string;
}): OperationSupport {
  return supportCell({
    state: 'unsupported',
    summary: spec.summary,
    evidence: ['none'],
  });
}

export function genericSupport(spec: {
  readonly summary: string;
  readonly refs: readonly MatrixEvidenceRef[];
}): OperationSupport {
  return supportCell({
    state: 'generic-fallback',
    summary: spec.summary,
    evidence: ['source'],
    refs: spec.refs,
  });
}

export function nativeCapabilitySupport(
  capability: TypedObjectCapability,
): OperationSupport {
  return supportCell({
    state: 'native',
    summary: capability.note,
    evidence: ['source'],
    refs: capability.evidence,
  });
}

export function overlayTypedCapabilities(spec: {
  readonly support: LifecycleSupport;
  readonly objectType: string;
  readonly capabilities: readonly TypedObjectCapability[];
}): LifecycleSupport {
  const entries = spec.capabilities.filter(
    (capability) =>
      capability.objectType.toUpperCase() === spec.objectType.toUpperCase(),
  );
  if (entries.length === 0) return spec.support;
  const next = { ...spec.support };
  for (const capability of entries) {
    for (const operation of capability.operations) {
      next[operation] = nativeCapabilitySupport(capability);
    }
  }
  return next;
}
