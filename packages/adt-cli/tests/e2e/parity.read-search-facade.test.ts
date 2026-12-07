/**
 * CLI + MCP parity coverage for the opt-in read/search facade surface.
 *
 * The facade itself is MCP-only; these cases prove that its shared service
 * behavior remains aligned with the corresponding CLI commands while the
 * parity harness explicitly opts into `toolSurface: 'both'`.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  startAdtHarness,
  runCliCommand,
  callMcpTool,
  type AdtHarness,
} from './index';

describe('CLI + MCP parity (read/search facade)', () => {
  let harness: AdtHarness;

  beforeAll(async () => {
    harness = await startAdtHarness({ toolSurface: 'both' });
  }, 30_000);

  afterAll(async () => {
    if (harness) await harness.stop();
  });

  it('parity: sap_read source matches CLI source get JSON output', async () => {
    const cli = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool(harness, 'sap_read', {
      action: 'source',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cli.json);
  });

  it('parity: sap_read object_structure matches CLI wb outline JSON output', async () => {
    const cli = await runCliCommand(harness, [
      'wb',
      'outline',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool(harness, 'sap_read', {
      action: 'object_structure',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cli.json);
  });

  it('parity: sap_search objects covers the CLI repository search path', async () => {
    const cli = await runCliCommand(harness, ['search', 'ZCL*', '--json']);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    expect(cli.stdout).toContain('ZCL_EXAMPLE');

    const mcp = await callMcpTool(harness, 'sap_search', {
      action: 'objects',
      query: 'ZCL*',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(JSON.stringify(mcp.json)).toContain('ZCL_EXAMPLE');
  });
});
