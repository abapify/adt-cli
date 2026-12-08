/**
 * CLI + MCP parity coverage for the opt-in partial activation facade surface.
 *
 * The facade itself is MCP-only; these cases exercise real corresponding CLI
 * activation commands while the parity harness explicitly opts into
 * `toolSurface: 'both'`. Mixed-type batch facade activation has no exact
 * single CLI counterpart and is therefore deliberately not represented here.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  startAdtHarness,
  runCliCommand,
  callMcpTool,
  type AdtHarness,
} from './index';

describe('CLI + MCP parity (activation facade)', () => {
  let harness: AdtHarness;

  beforeAll(async () => {
    harness = await startAdtHarness({ toolSurface: 'both' });
  }, 30_000);

  afterAll(async () => {
    if (harness) await harness.stop();
  });

  it('parity: sap_activate object covers the CLI class activation path', async () => {
    const cli = await runCliCommand(harness, [
      'class',
      'activate',
      'ZCL_EXAMPLE',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    expect(cli.json).toEqual([{ name: 'ZCL_EXAMPLE', status: 'activated' }]);

    const mcp = await callMcpTool<{
      status: string;
      count: number;
      objects: Array<{ name: string; type: string }>;
    }>(harness, 'sap_activate', {
      action: 'object',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json.status).toBe('activated');
    expect(mcp.json.count).toBe(1);
    expect(mcp.json.objects).toEqual([{ name: 'ZCL_EXAMPLE', type: 'CLAS' }]);
  });

  it('parity: sap_activate package covers the CLI package activation path', async () => {
    const cli = await runCliCommand(harness, [
      'package',
      'activate',
      '$TMP',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    expect(cli.json).toEqual([{ package: '$TMP', status: 'activated' }]);

    const mcp = await callMcpTool<{
      status: string;
      packageName: string;
      count?: number;
    }>(harness, 'sap_activate', {
      action: 'package',
      packageName: '$TMP',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(['activated', 'no_inactive_objects']).toContain(mcp.json.status);
    expect(mcp.json.packageName).toBe('$TMP');
  });
});
