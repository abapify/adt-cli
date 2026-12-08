/**
 * AUnit result normalization and execution-count helpers.
 */

import type { InferTypedSchema } from '@abapify/adt-schemas';
import { aunitResult } from '@abapify/adt-schemas';

export type AunitResultData = InferTypedSchema<typeof aunitResult>;
export type AunitProgram = NonNullable<
  AunitResultData['runResult']['program']
>[number];

/** Structural view of the raw AUnit XML shapes the tally traversal needs. */
interface AunitAlertLike {
  kind?: string;
  severity?: string;
}
interface AunitTestMethodLike {
  alerts?: { alert?: AunitAlertLike | AunitAlertLike[] };
}
interface AunitTestClassLike {
  testMethods?: { testMethod?: AunitTestMethodLike | AunitTestMethodLike[] };
}
interface AunitProgramLike {
  testClasses?: { testClass?: AunitTestClassLike | AunitTestClassLike[] };
}

type AunitTestMethodItem = AunitTestMethodLike;

function toArray<T>(value: T | readonly T[]): T[] {
  return Array.isArray(value) ? [...value] : [value as T];
}

interface TestTally {
  totalTests: number;
  passCount: number;
  failCount: number;
  errorCount: number;
}

function tallyMethod(tm: AunitTestMethodItem, tally: TestTally): void {
  tally.totalTests++;
  const alerts = tm?.alerts?.alert ?? [];
  const alertArr = toArray(alerts);
  if (alertArr.length === 0) {
    tally.passCount++;
    return;
  }
  const hasFail = alertArr.some(
    (a) => a?.kind === 'failedAssertion' || a?.severity === 'critical',
  );
  const hasError = alertArr.some(
    (a) => a?.kind === 'error' || a?.severity === 'fatal',
  );
  if (hasError) tally.errorCount++;
  else if (hasFail) tally.failCount++;
  else tally.passCount++;
}

/** Normalize AUnit response into a simple summary using proper schema types */
export function normalizeResult(response: AunitResultData): {
  totalTests: number;
  passCount: number;
  failCount: number;
  errorCount: number;
  programs: AunitProgram[];
} {
  const programs = response.runResult.program ?? [];
  const tally: TestTally = {
    totalTests: 0,
    passCount: 0,
    failCount: 0,
    errorCount: 0,
  };

  for (const prog of programs as AunitProgramLike[]) {
    const testClasses = prog.testClasses?.testClass ?? [];
    for (const tc of toArray(testClasses)) {
      const methods = tc?.testMethods?.testMethod ?? [];
      for (const tm of toArray(methods)) {
        tallyMethod(tm, tally);
      }
    }
  }

  return { ...tally, programs };
}

function alertCount(rawAlerts: unknown): number {
  if (!rawAlerts) return 0;
  return Array.isArray(rawAlerts) ? rawAlerts.length : 1;
}

export function resultCounts(programs: AunitProgram[]): {
  programs: number;
  testClasses: number;
  testMethods: number;
  findings: number;
} {
  let testClasses = 0;
  let testMethods = 0;
  let findings = 0;
  for (const program of programs) {
    const rawClasses = program.testClasses?.testClass ?? [];
    const classes = Array.isArray(rawClasses) ? rawClasses : [rawClasses];
    findings += alertCount(program.alerts?.alert);
    testClasses += classes.length;
    for (const testClass of classes) {
      const rawMethods = testClass?.testMethods?.testMethod ?? [];
      const methods = Array.isArray(rawMethods) ? rawMethods : [rawMethods];
      findings += alertCount(testClass.alerts?.alert);
      testMethods += methods.length;
      for (const method of methods) {
        findings += alertCount(method?.alerts?.alert);
      }
    }
  }
  return {
    programs: programs.length,
    testClasses,
    testMethods,
    findings,
  };
}
