/**
 * CLI + MCP parity for flow transport checkout reports.
 *
 * Uses `indexOnInexact` so both surfaces exercise the same deterministic
 * inventory-only path against the existing CTS fixture without fabricating an
 * Atom version feed. The CLI persists `--report` to a file; MCP embeds the
 * same pure report builder output in structured JSON.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  callMcpTool,
  runCliCommand,
  startAdtHarness,
  type AdtHarness,
} from './index';

describe('parity: flow checkout reports', () => {
  let harness: AdtHarness;
  let originalCwd: string;
  let baseDir: string;
  let cliRoot: string;
  let mcpRoot: string;

  beforeAll(async () => {
    originalCwd = process.cwd();
    baseDir = mkdtempSync(join(tmpdir(), 'adt-flow-parity-'));
    cliRoot = join(baseDir, 'cli');
    mcpRoot = join(baseDir, 'mcp');
    mkdirSync(cliRoot, { recursive: true });
    mkdirSync(mcpRoot, { recursive: true });
    writeFileSync(
      join(cliRoot, 'adt.config.mjs'),
      `export default {
  commands: ['@abapify/adt-flow/commands/flow'],
  flow: { format: { id: 'abapgit' } },
};
`,
      'utf8',
    );
    process.chdir(cliRoot);
    harness = await startAdtHarness({
      workspaceRoots: [mcpRoot],
      flowConfig: { format: { id: 'abapgit' } },
    });
  }, 30_000);

  afterAll(async () => {
    if (harness) await harness.stop();
    process.chdir(originalCwd);
    rmSync(baseDir, { recursive: true, force: true });
  });

  it('returns the same versioned checkout report through CLI file output and MCP JSON', async () => {
    const cli = await runCliCommand(harness, [
      'flow',
      'checkout',
      'tr',
      'DEVK900001',
      '--index-on-inexact',
      '--report',
      'checkout-report.json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const cliReport = JSON.parse(
      readFileSync(join(cliRoot, 'checkout-report.json'), 'utf8'),
    ) as unknown;

    const mcp = await callMcpTool<{
      indexedOnly?: boolean;
      report?: unknown;
    }>(harness, 'flow_checkout_tr', {
      transports: ['DEVK900001'],
      workspaceRoot: mcpRoot,
      indexOnInexact: true,
      report: true,
    });

    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json.indexedOnly).toBe(true);
    expect(mcp.json.report).toEqual(cliReport);
  }, 30_000);

  it('resolves the same impact report through CLI --note-impact-packages and MCP noteImpactPackages', async () => {
    const cli = await runCliCommand(harness, [
      'flow',
      'checkout',
      'tr',
      'DEVK900001',
      '--index-on-inexact',
      '--note-impact-packages',
      'ZMYPKG',
      '--report',
      'impact-report.json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const cliReport = JSON.parse(
      readFileSync(join(cliRoot, 'impact-report.json'), 'utf8'),
    ) as unknown;

    const mcp = await callMcpTool<{
      indexedOnly?: boolean;
      report?: unknown;
    }>(harness, 'flow_checkout_tr', {
      transports: ['DEVK900001'],
      workspaceRoot: mcpRoot,
      indexOnInexact: true,
      noteImpactPackages: ['ZMYPKG'],
      report: true,
    });

    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json.indexedOnly).toBe(true);
    expect(mcp.json.report).toEqual(cliReport);
  }, 30_000);
});
