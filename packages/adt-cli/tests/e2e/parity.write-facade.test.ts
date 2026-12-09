/**
 * CLI + MCP parity coverage for the opt-in partial source-write facade.
 *
 * The facade itself is MCP-only. This case exercises the real corresponding
 * CLI `source put` behavior while the parity harness explicitly opts into
 * `toolSurface: 'both'`. Full-source writing maps to `adt source put`, and
 * method-scoped editing maps to the same command's real `--method` mode.
 */

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  startAdtHarness,
  runCliCommand,
  callMcpTool,
  type AdtHarness,
} from './index';

let harness: AdtHarness;

beforeAll(async () => {
  harness = await startAdtHarness({ toolSurface: 'both' });
}, 30_000);

afterAll(async () => {
  if (harness) await harness.stop();
});

describe('CLI + MCP parity (write facade)', () => {
  it('parity: sap_write update_source covers the CLI source put path', async () => {
    const source = 'CLASS zcl_write_facade IMPLEMENTATION.\nENDCLASS.\n';
    const dir = mkdtempSync(join(tmpdir(), 'adt-cli-write-facade-'));
    const file = join(dir, 'zcl_write_facade.abap');
    writeFileSync(file, source, 'utf8');

    const cli = await runCliCommand(harness, [
      'source',
      'put',
      'ZCL_WRITE_FACADE',
      file,
      '--type',
      'CLAS',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<{
      status: string;
      object: string;
      action: string;
    }>(harness, 'sap_write', {
      action: 'update_source',
      objectName: 'ZCL_WRITE_FACADE',
      objectType: 'CLAS',
      sourceCode: source,
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual({
      status: 'updated',
      object: 'ZCL_WRITE_FACADE',
      action: 'update',
    });
  });

  it('parity: sap_write edit_method covers the CLI source put --method path', async () => {
    const replacementBody = "WRITE: / 'write facade method'.";
    const dir = mkdtempSync(join(tmpdir(), 'adt-cli-write-facade-method-'));
    const file = join(dir, 'do_something.abap');
    writeFileSync(file, replacementBody, 'utf8');

    const cli = await runCliCommand(harness, [
      'source',
      'put',
      'ZCL_EXAMPLE',
      file,
      '--type',
      'CLAS',
      '--method',
      'do_something',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    expect(cli.json).toMatchObject({
      objectName: 'ZCL_EXAMPLE',
      status: 'written',
    });

    const mcp = await callMcpTool<{
      status: string;
      object: string;
      action: string;
    }>(harness, 'sap_write', {
      action: 'edit_method',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      methodName: 'do_something',
      sourceCode: replacementBody,
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual({
      status: 'updated',
      object: 'ZCL_EXAMPLE',
      action: 'editMethod',
    });
  });
});

type CheckinParityProjection = {
  sourceDir: string;
  format: string;
  discovered: number;
  actions: unknown;
  totals: unknown;
  aborted: boolean;
  summary: string;
  groups: unknown;
};

function checkinProjection(json: unknown): CheckinParityProjection {
  const result = json as CheckinParityProjection & {
    apply?: { totals?: unknown };
  };
  return {
    sourceDir: result.sourceDir,
    format: result.format,
    discovered: result.discovered,
    actions: result.actions,
    totals: result.apply?.totals ?? result.totals,
    aborted: result.aborted,
    summary: result.summary,
    groups: result.groups,
  };
}

describe('CLI + MCP parity (write facade checkin actions)', () => {
  it('parity: canonical checkin dry-run matches facade checkin_dry_run projection', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'adt-checkin-facade-dry-'));
    const cli = await runCliCommand(harness, [
      'checkin',
      dir,
      '--dry-run',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool(harness, 'sap_write', {
      action: 'checkin_dry_run',
      sourceDir: dir,
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(checkinProjection(mcp.json)).toEqual(checkinProjection(cli.json));
  });

  it('parity: canonical empty-directory checkin apply matches facade checkin_apply projection', async () => {
    // This is truthful no-object apply evidence only: current mock coverage
    // does not support rich object lock/save/activation parity.
    const dir = mkdtempSync(join(tmpdir(), 'adt-checkin-facade-apply-'));
    const cli = await runCliCommand(harness, ['checkin', dir, '--json']);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool(harness, 'sap_write', {
      action: 'checkin_apply',
      sourceDir: dir,
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect((mcp.json as { discovered?: number }).discovered).toBe(0);
    expect(checkinProjection(mcp.json)).toEqual(checkinProjection(cli.json));
  });
});
