import {
  CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION,
  ControlPlaneContractError,
  type ControlPlaneBundle,
  type ControlPlanePayloadFamily,
  type ControlPlaneSignedPayload,
  type ControlPlaneValidationArtifact,
  type ControlPlaneValidationCheck,
  type ControlPlaneValidationReport,
} from './types';

const DEFAULT_NON_CLAIMS = Object.freeze([
  'No live SAP system validation is claimed.',
  'No SAP BTP, Destination Service, Cloud Connector, XSUAA, or principal-propagation validation is claimed.',
  'No high-availability, disaster-recovery, compliance, certification, or production-readiness outcome is claimed.',
  'Offline contract validation is static/unit evidence only.',
]);

export interface BundleValidationSuccess {
  readonly bundle: ControlPlaneBundle;
  readonly signedPayload: ControlPlaneSignedPayload;
  readonly canonicalBytes: string;
  readonly digest: string;
  readonly payloadDigests: Readonly<Record<ControlPlanePayloadFamily, string>>;
  readonly checks: readonly ControlPlaneValidationCheck[];
  readonly artifacts: readonly ControlPlaneValidationArtifact[];
}

export class ControlPlaneReportedValidationError extends ControlPlaneContractError {
  readonly reportChecks: readonly ControlPlaneValidationCheck[];

  constructor(
    code: string,
    message: string,
    reportChecks: readonly ControlPlaneValidationCheck[],
  ) {
    super(code, message);
    this.reportChecks = reportChecks;
  }
}

export function passCheck(
  code: string,
  message: string,
): ControlPlaneValidationCheck {
  return Object.freeze({
    code,
    status: 'pass',
    message,
    evidenceClass: 'static',
  });
}

export function unenforcedCheck(
  code: string,
  message: string,
): ControlPlaneValidationCheck {
  return Object.freeze({
    code,
    status: 'unenforced',
    message,
    evidenceClass: 'static',
  });
}

function failureCheck(error: unknown): ControlPlaneValidationCheck {
  if (error instanceof ControlPlaneContractError) {
    return Object.freeze({
      code: error.code,
      status: 'fail',
      message:
        'Contract validation failed; machine-readable code identifies the failed gate.',
      evidenceClass: 'static',
    });
  }
  return Object.freeze({
    code: 'CP_VALIDATION_INTERNAL_ERROR',
    status: 'fail',
    message: 'Validation failed without contract-specific classification.',
    evidenceClass: 'static',
  });
}

export function finalizeReport(input: {
  readonly environmentFingerprint?: string;
  readonly success?: BundleValidationSuccess;
  readonly failure?: unknown;
  readonly hasFailure?: boolean;
  readonly priorChecks?: readonly ControlPlaneValidationCheck[];
}): ControlPlaneValidationReport {
  const hasFailure = input.hasFailure === true;
  const checks = [
    ...(input.success?.checks ?? input.priorChecks ?? []),
    ...(hasFailure ? [failureCheck(input.failure)] : []),
  ];
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION,
    status: hasFailure ? 'fail' : 'pass',
    subject: Object.freeze({
      artifactType: 'control-plane-bundle',
      ...(input.success === undefined
        ? {}
        : {
            bundleId: input.success.bundle.bundleId,
            generation: input.success.bundle.generation,
            digest: input.success.digest,
          }),
    }),
    checks: Object.freeze(checks),
    artifacts: input.success?.artifacts ?? Object.freeze([]),
    evidenceClass: 'static',
    ...(input.environmentFingerprint === undefined
      ? {}
      : { environmentFingerprint: input.environmentFingerprint }),
    nonClaims: DEFAULT_NON_CLAIMS,
  });
}
