/**
 * Conservative SDK/ADK lifecycle inference from scanned model facts.
 */

import type { AdkModelFacts, AdkScanRow } from './compatibility-adk';
import {
  lifecycleSupport,
  supportCell,
  unsupportedSupport,
  type LifecycleSupport,
  type MatrixEvidenceRef,
  type OperationSupport,
} from './compatibility-model';

function registrationReference(row: AdkScanRow): MatrixEvidenceRef {
  return {
    file: row.file,
    symbol: row.constructorName,
    note: 'ADK registration and model-class source evidence.',
  };
}

function sourceBacked(
  summary: string,
  ref: MatrixEvidenceRef,
): OperationSupport {
  return supportCell({
    state: 'source-backed-only',
    summary,
    evidence: ['source'],
    refs: [ref],
  });
}

function hasReadImplementation(facts: AdkModelFacts): boolean {
  return [facts.hasStaticGet, facts.hasLoad, facts.base !== ''].some(Boolean);
}

function sdkRead(row: AdkScanRow, ref: MatrixEvidenceRef): OperationSupport {
  const facts = row.facts;
  if (!hasReadImplementation(facts)) {
    return supportCell({
      state: 'unknown',
      summary:
        'Registration exists, but no concrete load/read implementation was identified.',
      evidence: ['none'],
      refs: [ref],
    });
  }
  return supportCell({
    state: 'native',
    summary:
      facts.base === 'AdkReadOnlyDiscoveryObject'
        ? 'Read-only typed ADK object model.'
        : 'Typed ADK object model exposes a load/read path.',
    evidence: ['source'],
    refs: [ref],
  });
}

function writableBase(facts: AdkModelFacts): boolean {
  if (facts.base === 'AdkReadOnlyDiscoveryObject') return false;
  return ['AdkCrudSourceObject', 'AdkMainObject', 'AdkObject'].includes(
    facts.base,
  );
}

function writableStructure(facts: AdkModelFacts): boolean {
  return [writableBase(facts), facts.hasSaveMainSource].some(Boolean);
}

function explicitWriteReadOnly(facts: AdkModelFacts): boolean {
  return [
    facts.writeIsReadOnly,
    facts.base === 'AdkReadOnlyDiscoveryObject',
  ].some(Boolean);
}

function sourceBackedOperation(spec: {
  readonly ref: MatrixEvidenceRef;
  readonly readOnly: boolean;
  readonly hasStructure: boolean;
  readonly readOnlySummary: string;
  readonly missingSummary: string;
  readonly presentSummary: string;
}): OperationSupport {
  if (spec.readOnly) {
    return unsupportedSupport({ summary: spec.readOnlySummary });
  }
  if (!spec.hasStructure) {
    return unsupportedSupport({ summary: spec.missingSummary });
  }
  return sourceBacked(spec.presentSummary, spec.ref);
}

type SourceBackedOperationName = 'write' | 'activate';

const SOURCE_BACKED_OPERATION_RULES: Record<
  SourceBackedOperationName,
  {
    readonly readOnly: (facts: AdkModelFacts) => boolean;
    readonly structure: (facts: AdkModelFacts) => boolean;
    readonly readOnlySummary: string;
    readonly missingSummary: string;
    readonly presentSummary: string;
  }
> = {
  write: {
    readOnly: explicitWriteReadOnly,
    structure: writableStructure,
    readOnlySummary:
      'The ADK class explicitly overrides write paths as read-only.',
    missingSummary: 'No typed ADK write path was identified.',
    presentSummary:
      'Writable ADK model structure exists, but exact lifecycle behavior is not live-verified.',
  },
  activate: {
    readOnly: activationReadOnly,
    structure: activationStructure,
    readOnlySummary:
      'The ADK class explicitly overrides activation as read-only.',
    missingSummary: 'No typed ADK activation path was identified.',
    presentSummary:
      'Activation structure exists on the typed ADK model, but runtime reachability is not live-verified.',
  },
};

function sdkSourceBackedOperation(
  row: AdkScanRow,
  ref: MatrixEvidenceRef,
  operation: SourceBackedOperationName,
): OperationSupport {
  const rule = SOURCE_BACKED_OPERATION_RULES[operation];
  return sourceBackedOperation({
    ref,
    readOnly: rule.readOnly(row.facts),
    hasStructure: rule.structure(row.facts),
    readOnlySummary: rule.readOnlySummary,
    missingSummary: rule.missingSummary,
    presentSummary: rule.presentSummary,
  });
}

function sdkCreate(row: AdkScanRow, ref: MatrixEvidenceRef): OperationSupport {
  const facts = row.facts;
  if (facts.saveIsReadOnly) {
    return unsupportedSupport({
      summary: 'The ADK class explicitly overrides save paths as read-only.',
    });
  }
  if (facts.writeIsReadOnly) {
    return unsupportedSupport({
      summary: 'The ADK class explicitly overrides write paths as read-only.',
    });
  }
  if (facts.hasStaticCreate) {
    return supportCell({
      state: 'native',
      summary: 'Typed static ADK create factory exists.',
      evidence: ['source'],
      refs: [ref],
    });
  }
  if (!writableStructure(facts)) {
    return unsupportedSupport({
      summary: 'No typed ADK create path was identified.',
    });
  }
  return sourceBacked(
    'The writable ADK base can attempt create-mode saves, but no exact per-type create proof is claimed.',
    ref,
  );
}

function sdkDelete(row: AdkScanRow, ref: MatrixEvidenceRef): OperationSupport {
  if (!row.facts.hasStaticDelete) {
    return unsupportedSupport({
      summary: 'No typed ADK delete operation was identified.',
    });
  }
  return supportCell({
    state: 'native',
    summary: 'Typed static ADK delete operation exists.',
    evidence: ['source'],
    refs: [ref],
  });
}

function activationReadOnly(facts: AdkModelFacts): boolean {
  return [
    facts.activateIsReadOnly,
    facts.writeIsReadOnly,
    facts.base === 'AdkReadOnlyDiscoveryObject',
  ].some(Boolean);
}

function activationStructure(facts: AdkModelFacts): boolean {
  return [writableBase(facts), facts.hasActivate].some(Boolean);
}

export function sdkLifecycle(row: AdkScanRow | undefined): LifecycleSupport {
  if (!row) {
    return lifecycleSupport(() =>
      unsupportedSupport({
        summary:
          'No ADK object registration was found in the bounded ADK object-model scan.',
      }),
    );
  }
  const ref = registrationReference(row);
  return {
    read: sdkRead(row, ref),
    write: sdkSourceBackedOperation(row, ref, 'write'),
    create: sdkCreate(row, ref),
    delete: sdkDelete(row, ref),
    activate: sdkSourceBackedOperation(row, ref, 'activate'),
  };
}
