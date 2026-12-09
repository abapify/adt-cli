/**
 * CLI + MCP parity coverage for the opt-in partial transport facade.
 *
 * The facade itself is MCP-only; these cases exercise real corresponding CLI
 * CTS commands while the parity harness explicitly opts into `toolSurface:
 * 'both'` and write-safety opt-ins. Composite filtered search and transport
 * management beyond exact task creation, composite creation, release, and
 * reassign have no implemented facade counterpart.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  startAdtHarness,
  runCliCommand,
  callMcpTool,
  type AdtHarness,
  type CliRunResult,
} from './index';

function extractJson<T = unknown>(cli: CliRunResult): T | undefined {
  if (cli.json !== undefined) return cli.json as T;
  const text = cli.stdout;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character !== '[' && character !== '{') continue;
    try {
      return JSON.parse(text.slice(index)) as T;
    } catch {
      // Keep scanning for the JSON payload after progress output.
    }
  }
  return undefined;
}

describe('CLI + MCP parity (transport facade)', () => {
  let harness: AdtHarness;

  beforeAll(async () => {
    harness = await startAdtHarness({ toolSurface: 'both' });
  }, 30_000);

  afterAll(async () => {
    if (harness) await harness.stop();
  });

  it('parity: sap_transport list covers the CLI transport list path', async () => {
    const cli = await runCliCommand(harness, ['cts', 'tr', 'list', '--json']);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliList = extractJson<Array<{ number: string }>>(cli);
    expect(Array.isArray(cliList)).toBe(true);

    const mcp = await callMcpTool<{
      count: number;
      transports: Array<{ number: string }>;
    }>(harness, 'sap_transport', { action: 'list' });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json.count).toBe(cliList?.length);
    expect(mcp.json.transports).toEqual(cliList);
  });

  it('parity: sap_transport inspect covers the CLI transport get path', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'get',
      'DEVK900001',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliTransport = extractJson<Record<string, unknown>>(cli);
    expect(JSON.stringify(cliTransport)).toContain('DEVK900001');

    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      { action: 'inspect', transport: 'DEVK900001' },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliTransport);
  });

  it('parity: sap_transport objects covers the CLI transport objects path', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'objects',
      'DEVK900001',
      '--type',
      'CLAS',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliObjects = extractJson<{
      transports: string[];
      objects: Array<{ type: string; source_transport: string }>;
    }>(cli);
    expect(cliObjects?.transports).toEqual(['DEVK900001']);

    const mcp = await callMcpTool<typeof cliObjects>(harness, 'sap_transport', {
      action: 'objects',
      transport: 'DEVK900001',
      type: 'CLAS',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliObjects);

    const cliCommaOnly = await runCliCommand(harness, [
      'cts',
      'tr',
      'objects',
      'DEVK900001',
      '--type',
      ', ',
      '--json',
    ]);
    expect(
      cliCommaOnly.exitCode,
      cliCommaOnly.stderr || cliCommaOnly.stdout,
    ).toBe(0);
    const cliCommaOnlyObjects = extractJson(cliCommaOnly);
    const mcpCommaOnly = await callMcpTool(harness, 'sap_transport', {
      action: 'objects',
      transport: 'DEVK900001',
      type: ', ',
    });
    expect(mcpCommaOnly.isError, JSON.stringify(mcpCommaOnly.json)).toBe(false);
    expect(mcpCommaOnly.json).toEqual(cliCommaOnlyObjects);
  });

  it('parity: sap_transport metadata covers the CLI metadata path', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'metadata',
      'DEVK900001',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliMetadata = extractJson<Record<string, unknown>>(cli);

    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      { action: 'metadata', transport: 'DEVK900001' },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliMetadata);
  });

  it('parity: sap_transport release covers canonical CLI release JSON output', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'release',
      'DEVK900001',
      '--skip-check',
      '--yes',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliPayload = extractJson<Record<string, unknown>>(cli);
    expect(cliPayload).toEqual({
      status: 'released',
      transport: 'DEVK900001',
      releaseAll: false,
      result: { success: true },
    });

    await harness.mock.reset();
    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      { action: 'release', transport: 'DEVK900001' },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliPayload);
    await harness.mock.reset();
  });

  it('parity: sap_transport update covers canonical CLI update JSON output', async () => {
    await harness.mock.reset();
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'set',
      'DEVK900001',
      '--description',
      'Parity updated transport',
      '--target',
      'QAS',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliPayload = extractJson<Record<string, unknown>>(cli);
    expect(cliPayload).toEqual({
      status: 'updated',
      transport: 'DEVK900001',
      description: 'Parity updated transport',
      target: 'QAS',
    });

    await harness.mock.reset();
    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      {
        action: 'update',
        transport: 'DEVK900001',
        description: 'Parity updated transport',
        target: 'QAS',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliPayload);
    await harness.mock.reset();
  });

  it('parity: sap_transport delete covers canonical CLI delete against reset mock state', async () => {
    await harness.mock.reset();
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'delete',
      'DEVK900001',
      '-y',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    expect(extractJson(cli)).toEqual({
      deleted: 'DEVK900001',
      success: true,
    });
    expect(
      harness.mock.requests.some(
        (request) =>
          request.method === 'DELETE' &&
          request.url.startsWith(
            '/sap/bc/adt/cts/transportrequests/DEVK900001',
          ),
      ),
    ).toBe(true);

    await harness.mock.reset();
    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      { action: 'delete', transport: 'DEVK900001' },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual({
      status: 'deleted',
      transport: 'DEVK900001',
    });
    expect(
      harness.mock.requests.filter(
        (request) =>
          request.method === 'DELETE' &&
          request.url.startsWith(
            '/sap/bc/adt/cts/transportrequests/DEVK900001',
          ),
      ),
    ).toHaveLength(1);

    const readback = await callMcpTool<Record<string, unknown>>(
      harness,
      'cts_get_transport',
      { transport: 'DEVK900001' },
    );
    expect(readback.isError).toBe(true);
    await harness.mock.reset();
  });

  it('parity: sap_transport reassign covers canonical CLI reassign JSON output', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'reassign',
      'DEVK900001',
      'NEWOWNER',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliPayload = extractJson<Record<string, unknown>>(cli);
    expect(cliPayload).toEqual({
      status: 'reassigned',
      transport: 'DEVK900001',
      previousOwner: 'DEVELOPER',
      newOwner: 'NEWOWNER',
      recursive: false,
    });

    await harness.mock.reset();
    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      {
        action: 'reassign',
        transport: 'DEVK900001',
        newOwner: 'NEWOWNER',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliPayload);
    await harness.mock.reset();
  });

  it('parity: sap_transport create_request_with_task covers canonical CLI create with explicit owner', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'create',
      '-d',
      'Composite parity transport',
      '-t',
      'K',
      '--target',
      'LOCAL',
      '--owner',
      'JOHN.DOE',
      '--no-interactive',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliPayload = extractJson<Record<string, unknown>>(cli);
    expect(cliPayload).toEqual({
      transport: 'DEVK900099',
      description: 'Composite parity transport',
      type: 'RQRQ',
      target: 'LOCAL',
      owner: 'TESTUSER',
      status: 'Modifiable',
      tasks: [{ number: 'DEVK900100', owner: 'JOHN.DOE' }],
    });

    await harness.mock.reset();
    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      {
        action: 'create_request_with_task',
        description: 'Composite parity transport',
        type: 'K',
        target: 'LOCAL',
        owner: 'JOHN.DOE',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliPayload);
    await harness.mock.reset();
  });

  it('parity: omitted create_request_with_task owner uses the typed fixture current user', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'create',
      '-d',
      'Current user parity transport',
      '--no-interactive',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliPayload = extractJson<{
      owner: string;
      tasks: Array<{ owner: string }>;
    }>(cli);
    expect(cliPayload?.tasks).toEqual([
      { number: 'DEVK900100', owner: 'DEVELOPER' },
    ]);

    await harness.mock.reset();
    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      {
        action: 'create_request_with_task',
        description: 'Current user parity transport',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliPayload);
    await harness.mock.reset();
  });

  it('parity: sap_transport create_task covers the CLI task create path', async () => {
    const cli = await runCliCommand(harness, [
      'cts',
      'tr',
      'task',
      'create',
      'DEVK900001',
      'NEWOWNER',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliPayload = extractJson<Record<string, unknown>>(cli);
    expect(cliPayload).toEqual({
      status: 'created',
      transport: 'DEVK900001',
      task: 'DEVK900004',
      owner: 'NEWOWNER',
    });

    await harness.mock.reset();
    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'sap_transport',
      {
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'NEWOWNER',
      },
    );
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual(cliPayload);
    await harness.mock.reset();
  });
});
