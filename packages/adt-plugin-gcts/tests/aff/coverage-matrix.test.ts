/**
 * Coverage-matrix regression test: the reported support metric must reflect
 * production AFF round-trip evidence rather than dedicated file count.
 */

import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

interface CoverageRow {
  type: string;
  handler: string;
  support: string;
  companions: number;
  companionKinds: string[];
  roundtripValidation?: {
    status: string;
    total: number;
    passed: number;
    failures: string[];
    examples: Array<{
      example: string;
      status: string;
      schemaValid: boolean;
      metadataMismatches: string[];
      companionMismatches: string[];
    }>;
  };
}

interface CoverageReport {
  rows: CoverageRow[];
  dedicated: number;
  genericRoundtrip: number;
  partial: number;
  failing: number;
  unverified: number;
  unsupported: number;
  covered: number;
  total: number;
  coverage: number;
}

function runCoverage(): CoverageReport {
  const stdout = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/aff-coverage.ts', '--json'],
    { cwd: PKG_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  return JSON.parse(stdout) as CoverageReport;
}

let report: CoverageReport;

before(() => {
  report = runCoverage();
});

describe('AFF coverage matrix support metric', () => {
  it('counts dedicated plus generic production round-trips', () => {
    assert.equal(report.total, 87);
    assert.equal(report.covered, report.dedicated + report.genericRoundtrip);
    assert.equal(report.dedicated, 12);
    assert.equal(report.genericRoundtrip, 73);
    assert.equal(report.coverage, 98);
    assert.equal(report.partial, 0);
    assert.equal(report.failing, 0);
    assert.equal(report.unsupported, 0);
  });

  it('requires every upstream example to pass the production ADK round-trip', () => {
    const verified = report.rows.filter(
      (row) => (row.roundtripValidation?.total ?? 0) > 0,
    );
    assert.equal(verified.length, 85);
    for (const row of verified) {
      const validation = row.roundtripValidation!;
      assert.equal(
        validation.status,
        'roundtrip',
        `${row.type}: ${validation.failures.join('; ')}`,
      );
      assert.equal(validation.passed, validation.total);
      for (const example of validation.examples) {
        assert.equal(
          example.status,
          'roundtrip',
          `${row.type}/${example.example}`,
        );
        assert.equal(example.schemaValid, true);
        assert.deepEqual(example.metadataMismatches, []);
        assert.deepEqual(example.companionMismatches, []);
      }
    }
  });

  it('keeps the dedicated-handler set explicit', () => {
    assert.deepEqual(
      report.rows
        .filter((row) => row.handler === 'dedicated')
        .map((row) => row.type),
      [
        'bdef',
        'clas',
        'dcls',
        'ddls',
        'doma',
        'dtel',
        'fugr',
        'intf',
        'msag',
        'prog',
        'srvb',
        'srvd',
      ],
    );
  });

  it('keeps types without upstream examples explicitly unverified', () => {
    assert.deepEqual(
      report.rows
        .filter((row) => row.support === 'unverified')
        .map((row) => row.type),
      ['http', 'smtg'],
    );
  });

  it('reports companion-file evidence separately from metadata support', () => {
    const ddla = report.rows.find((row) => row.type === 'ddla');
    assert.ok(ddla);
    assert.equal(ddla.companions, 1);
    assert.deepEqual(ddla.companionKinds, ['acds']);

    const csnm = report.rows.find((row) => row.type === 'csnm');
    assert.ok(csnm);
    assert.equal(csnm.companions, 1);
    assert.deepEqual(csnm.companionKinds, ['csn']);
  });
});
