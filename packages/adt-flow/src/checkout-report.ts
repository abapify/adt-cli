import { compareStrings } from './deterministic';
import type { FlowCheckoutResult, FlowSkippedObject } from './types';

export interface FlowPartialReport {
  schemaVersion: 1;
  requestedTransports: string[];
  skipped: FlowSkippedObject[];
  /** Successfully materialized explicit inexact evidence, when present. */
  caveats?: FlowSkippedObject[];
}

export type FlowCheckoutReport = FlowPartialReport &
  Pick<
    FlowCheckoutResult,
    | 'mode'
    | 'scopeTransports'
    | 'inventory'
    | 'inventoryResolutions'
    | 'descriptors'
    | 'absentObjects'
    | 'derived'
    | 'caveats'
  > & {
    coverageVersion: 1;
    indexedOnly: boolean;
  };

/** Build the existing omission-report contract without storage or side effects. */
export function createFlowPartialReport(
  result: FlowCheckoutResult,
): FlowPartialReport {
  return {
    schemaVersion: 1,
    requestedTransports: [...result.requestedTransports],
    skipped: result.skipped
      .map((entry) => ({ ...entry }))
      .sort(
        (a, b) =>
          compareStrings(a.object, b.object) ||
          compareStrings(a.component, b.component) ||
          compareStrings(a.diagnostic, b.diagnostic) ||
          compareStrings(a.sourceTransport ?? '', b.sourceTransport ?? ''),
      ),
    ...(result.caveats === undefined
      ? {}
      : {
          caveats: result.caveats
            .map((entry) => ({ ...entry }))
            .sort(
              (a, b) =>
                compareStrings(a.object, b.object) ||
                compareStrings(a.component, b.component) ||
                compareStrings(a.diagnostic, b.diagnostic) ||
                compareStrings(
                  a.sourceTransport ?? '',
                  b.sourceTransport ?? '',
                ),
            ),
        }),
  };
}

/** Report checkout facts; an empty skipped list alone does not prove completeness. */
export function createFlowCheckoutReport(
  result: FlowCheckoutResult,
): FlowCheckoutReport {
  const partial = createFlowPartialReport(result);
  return {
    schemaVersion: partial.schemaVersion,
    requestedTransports: partial.requestedTransports,
    mode: result.mode,
    scopeTransports: [...result.scopeTransports],
    ...(result.inventory === undefined
      ? {}
      : { inventory: [...result.inventory] }),
    ...(result.inventoryResolutions === undefined
      ? {}
      : { inventoryResolutions: [...result.inventoryResolutions] }),
    descriptors: [...result.descriptors],
    ...(result.absentObjects === undefined
      ? {}
      : { absentObjects: [...result.absentObjects] }),
    indexedOnly: result.indexedOnly === true,
    coverageVersion: 1,
    skipped: partial.skipped,
    ...(result.derived === undefined
      ? {}
      : {
          derived: [...result.derived].sort(
            (a, b) =>
              compareStrings(a.object, b.object) ||
              compareStrings(a.component, b.component) ||
              compareStrings(a.diagnostic, b.diagnostic) ||
              compareStrings(a.sourceTransport ?? '', b.sourceTransport ?? ''),
          ),
        }),
    ...(result.caveats === undefined
      ? {}
      : {
          caveats: [...result.caveats].sort(
            (a, b) =>
              compareStrings(a.object, b.object) ||
              compareStrings(a.component, b.component) ||
              compareStrings(a.diagnostic, b.diagnostic) ||
              compareStrings(a.sourceTransport ?? '', b.sourceTransport ?? ''),
          ),
        }),
  };
}
