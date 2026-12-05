/**
 * Coverage-matrix regression test: the reported support metric must reflect
 * schema-backed generic emission evidence rather than dedicated file count.
 */

import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

interface CoverageRow {
  type: string;
  support: string;
  companions: number;
  companionKinds: string[];
}

interface CoverageReport {
  rows: CoverageRow[];
  dedicated: number;
  schemaBacked: number;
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
  it('counts dedicated plus schema-backed generic metadata serialization', () => {
    assert.equal(report.total, 87);
    assert.equal(report.covered, report.dedicated + report.schemaBacked);
    assert.equal(report.dedicated, 12);
    assert.equal(report.schemaBacked, 73);
    assert.equal(report.coverage, 98);
    assert.equal(report.partial, 0);
    assert.equal(report.failing, 0);
    assert.equal(report.unsupported, 0);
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
