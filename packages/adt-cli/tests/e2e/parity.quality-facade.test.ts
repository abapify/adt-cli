/**
 * CLI + MCP parity coverage for the opt-in partial quality facade surface.
 *
 * The facade itself is MCP-only; these cases prove that facade behavior backed
 * by real CLI commands remains aligned while the parity harness explicitly
 * opts into `toolSurface: 'both'`. AUnit coverage parity is exercised in
 * parity.coverage.test.ts because that harness already owns the real CLI AUnit
 * coverage comparison; ATC facade parity remains absent because the default
 * CLI harness has no real ATC command coverage to compare against.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  startAdtHarness,
  runCliCommand,
  callMcpTool,
  type AdtHarness,
} from './index';

describe('CLI + MCP parity (quality facade)', () => {
  let harness: AdtHarness;

  beforeAll(async () => {
    harness = await startAdtHarness({ toolSurface: 'both' });
  }, 30_000);

  afterAll(async () => {
    if (harness) await harness.stop();
  });

  it('parity: sap_quality syntax_check covers the CLI single-object check path', async () => {
    const cli = await runCliCommand(harness, [
      'check',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    expect(Array.isArray(cli.json)).toBe(true);

    const mcp = await callMcpTool<{
      hasErrors: boolean;
      hasWarnings: boolean;
      reports: unknown[];
    }>(harness, 'sap_quality', {
      action: 'syntax_check',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(typeof mcp.json.hasErrors).toBe('boolean');
    expect(mcp.json.reports).toEqual(cli.json);
  });

  it('parity: sap_quality lint matches CLI lint JSON output', async () => {
    const source =
      "REPORT zquality_facade_parity.\nSTART-OF-SELECTION.\n  WRITE 'ok'.\n";
    const cli = await runCliCommand(harness, [
      'lint',
      'zquality_facade_parity.abap',
      '--source',
      source,
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<{ issues: unknown[] }>(
      harness,
      'sap_quality',
      {
        action: 'lint',
        source,
        objectName: 'ZQUALITY_FACADE_PARITY',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cli.json);
  });

  it('parity: sap_quality lint_and_fix matches CLI lint fix JSON output', async () => {
    const source =
      "REPORT zquality_facade_fix.\nSTART-OF-SELECTION.\n  WRITE 'ok'.\n";
    const cli = await runCliCommand(harness, [
      'lint',
      'zquality_facade_fix.abap',
      '--source',
      source,
      '--fix',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<{ source: string; remaining: unknown[] }>(
      harness,
      'sap_quality',
      {
        action: 'lint_and_fix',
        source,
        objectName: 'ZQUALITY_FACADE_FIX',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cli.json);
  });

  it('parity: sap_quality list_rules matches CLI lint rule-list JSON output', async () => {
    const cli = await runCliCommand(harness, [
      'lint',
      '--list-rules',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<{ rules: unknown[] }>(
      harness,
      'sap_quality',
      {
        action: 'list_rules',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cli.json);
  });
});
