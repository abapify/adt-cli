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
  harness = await startAdtHarness({
    toolSurface: 'both',
    strictClassMetadata: true,
  });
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

  it('parity: lintBeforeWrite blocks parser-error source on both CLI and MCP', async () => {
    // Regression coverage for the pre-fix defect: the lint gate used
    // `<objectName>.abap`, which abaplint artifact resolution never parses,
    // so the blocking parser_error diagnostic could not fire. Both surfaces
    // must now reject the write before any PUT.
    const brokenSource =
      'CLASS zcl_write_facade DEFINITION.\nENDCLASS.\n@@@garbage###\n';
    const dir = mkdtempSync(join(tmpdir(), 'adt-cli-lint-gate-'));
    const file = join(dir, 'zcl_write_facade.clas.abap');
    writeFileSync(file, brokenSource, 'utf8');

    const putsBefore = harness.mock.requests.filter(
      (r) => r.method === 'PUT' && r.url.includes('/source/main'),
    ).length;

    const cli = await runCliCommand(harness, [
      'source',
      'put',
      'ZCL_WRITE_FACADE',
      file,
      '--type',
      'CLAS',
      '--lint-before-write',
    ]);
    expect(cli.exitCode, cli.stdout).not.toBe(0);
    expect(cli.stderr).toMatch(/Lint blocked write/);
    expect(cli.stderr).toMatch(/parser_error/);

    const mcp = await callMcpTool(harness, 'sap_write', {
      action: 'update_source',
      objectName: 'ZCL_WRITE_FACADE',
      objectType: 'CLAS',
      lintBeforeWrite: true,
      sourceCode: brokenSource,
    });
    expect(mcp.isError).toBe(true);
    expect(JSON.stringify(mcp.json ?? mcp.raw ?? '')).toMatch(
      /blocked_by_lint/,
    );

    const putsAfter = harness.mock.requests.filter(
      (r) => r.method === 'PUT' && r.url.includes('/source/main'),
    ).length;
    expect(putsAfter).toBe(putsBefore);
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

describe('CLI + MCP parity (create object with source facade)', () => {
  it('parity: facade create_object_with_source covers the canonical CLI class create+write sequence', async () => {
    const source =
      'CLASS zcl_create_parity DEFINITION.\nENDCLASS.\nCLASS zcl_create_parity IMPLEMENTATION.\nENDCLASS.\n';
    const classShellCreates = () =>
      harness.mock.requests.filter(
        (r) =>
          r.method === 'POST' &&
          r.url.split('?')[0] === '/sap/bc/adt/oo/classes',
      );
    const shellCreatesBefore = classShellCreates().length;

    // Canonical CLI sequence: typed ADK `class create` shell creation
    // followed by `class write` full-source write.
    const create = await runCliCommand(harness, [
      'class',
      'create',
      'ZCL_CREATE_PARITY',
      'Parity composite class',
      '$TMP',
      '--json',
    ]);
    expect(create.exitCode, create.stderr || create.stdout).toBe(0);
    expect(create.json).toMatchObject({
      name: 'ZCL_CREATE_PARITY',
      status: 'created',
    });

    const dir = mkdtempSync(join(tmpdir(), 'adt-cli-create-parity-'));
    const file = join(dir, 'zcl_create_parity.clas.abap');
    writeFileSync(file, source, 'utf8');
    const write = await runCliCommand(harness, [
      'class',
      'write',
      'ZCL_CREATE_PARITY',
      file,
    ]);
    expect(write.exitCode, write.stderr || write.stdout).toBe(0);

    // Facade composite performs the same create-then-write sequence as one
    // MCP call through the exact shared creation and full-source write
    // behavior.
    const mcp = await callMcpTool<{
      status: string;
      objectName: string;
      objectType: string;
      create: { status: string; objectName: string; objectType: string };
      write: { status: string; object: string; action: string };
    }>(harness, 'sap_write', {
      action: 'create_object_with_source',
      objectName: 'ZCL_CREATE_PARITY_MCP',
      objectType: 'CLAS',
      description: 'Parity composite class',
      packageName: '$TMP',
      sourceCode: source,
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual({
      status: 'created_with_source',
      objectName: 'ZCL_CREATE_PARITY_MCP',
      objectType: 'CLAS',
      create: {
        status: 'created',
        objectName: 'ZCL_CREATE_PARITY_MCP',
        objectType: 'CLAS',
        description: 'Parity composite class',
        packageName: '$TMP',
      },
      write: {
        status: 'updated',
        object: 'ZCL_CREATE_PARITY_MCP',
        action: 'update',
      },
    });

    // The mock harness records created class metadata but does not persist
    // written source per object, so final source-state comparison is not
    // claimed here. Assert the two shell creations and the two object-specific
    // source writes instead.
    const newShellCreates = classShellCreates().slice(shellCreatesBefore);
    expect(newShellCreates).toHaveLength(2);
    expect(newShellCreates[0]?.body).toContain('ZCL_CREATE_PARITY');
    expect(newShellCreates[1]?.body).toContain('ZCL_CREATE_PARITY_MCP');
    const sourceWrites = harness.mock.requests.filter(
      (r) => r.method === 'PUT' && r.url.includes('/source/main'),
    );
    expect(
      sourceWrites.some((r) =>
        r.url.includes('/oo/classes/zcl_create_parity/'),
      ),
    ).toBe(true);
    expect(
      sourceWrites.some((r) =>
        r.url.includes('/oo/classes/zcl_create_parity_mcp/'),
      ),
    ).toBe(true);
  });

  it('strict class metadata preserves dollar sequences in descriptions literally', async () => {
    const create = await runCliCommand(harness, [
      'class',
      'create',
      'ZCL_DOLLAR_SEQUENCE',
      'Cost $$ and $& tax',
      '$TMP',
      '--json',
    ]);
    expect(create.exitCode, create.stderr || create.stdout).toBe(0);

    const response = await fetch(
      `${harness.connection.baseUrl}/sap/bc/adt/oo/classes/zcl_dollar_sequence`,
    );
    expect(response.status).toBe(200);
    const metadata = await response.text();
    expect(metadata).toContain('adtcore:description="Cost $$ and $&amp; tax"');
    expect(metadata).not.toContain('Sample class');
  });

  it('parity: facade composite never activates the object', async () => {
    const before = harness.mock.requests.filter((r) =>
      r.url.includes('/sap/bc/adt/activation'),
    ).length;
    const mcp = await callMcpTool(harness, 'sap_write', {
      action: 'create_object_with_source',
      objectName: 'ZCL_CREATE_NOACT',
      objectType: 'CLAS',
      description: 'No activation parity class',
      packageName: '$TMP',
      sourceCode: 'CLASS zcl_create_noact DEFINITION.\nENDCLASS.\n',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    const after = harness.mock.requests.filter((r) =>
      r.url.includes('/sap/bc/adt/activation'),
    ).length;
    expect(after).toBe(before);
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

describe('CLI + MCP parity (write facade delete_object action)', () => {
  it('parity: canonical CLI class delete and facade delete_object both delete through the typed class endpoint', async () => {
    // Observable-outcome parity evidence only. Pre-existing semantic
    // differences are documented rather than forced:
    // - The canonical CLI delete uses the ADK lock/delete/unlock lifecycle:
    //   it locks the object first, deletes with the lock handle, and releases
    //   the lock on every outcome.
    // - The facade (like fine-grained MCP delete_object) issues one typed
    //   contract DELETE with optional corrNr transport correlation and no
    //   editor lock lifecycle. This slice does not rewrite either semantic.
    // Strict class metadata mode truthfully 404s unknown objects, so both
    // deletion targets are created first; lifecycle evidence below is
    // limited to the delete phase via the recorded request boundary.
    for (const name of ['ZCL_DELETE_PARITY_CLI', 'ZCL_DELETE_PARITY_MCP']) {
      const setup = await runCliCommand(harness, [
        'class',
        'create',
        name,
        'Delete parity class',
        '$TMP',
      ]);
      expect(setup.exitCode, setup.stderr || setup.stdout).toBe(0);
    }

    const before = harness.mock.requests.length;

    const cli = await runCliCommand(harness, [
      'class',
      'delete',
      'ZCL_DELETE_PARITY_CLI',
      '-y',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<{
      status: string;
      objectName: string;
      objectType: string;
    }>(harness, 'sap_write', {
      action: 'delete_object',
      objectName: 'ZCL_DELETE_PARITY_MCP',
      objectType: 'CLAS',
      transport: 'DEVK900001',
    });
    expect(mcp.isError, JSON.stringify(mcp.json)).toBe(false);
    expect(mcp.json).toEqual({
      status: 'deleted',
      objectName: 'ZCL_DELETE_PARITY_MCP',
      objectType: 'CLAS',
    });

    const requests = harness.mock.requests.slice(before);
    // CLI lifecycle evidence: lock, delete, unlock around the object URI.
    const cliLock = requests.find(
      (r) =>
        r.url.includes('/oo/classes/zcl_delete_parity_cli') &&
        r.url.includes('_action=LOCK'),
    );
    const cliDelete = requests.find(
      (r) =>
        r.method === 'DELETE' &&
        r.url.includes('/oo/classes/zcl_delete_parity_cli'),
    );
    const cliUnlock = requests.find(
      (r) =>
        r.url.includes('/oo/classes/zcl_delete_parity_cli') &&
        r.url.includes('_action=UNLOCK'),
    );
    expect(cliLock, 'CLI delete must lock first').toBeTruthy();
    expect(cliDelete, 'CLI delete must issue the object DELETE').toBeTruthy();
    expect(cliUnlock, 'CLI delete must release the lock').toBeTruthy();
    expect(
      requests.indexOf(cliLock!) < requests.indexOf(cliDelete!) &&
        requests.indexOf(cliDelete!) < requests.indexOf(cliUnlock!),
      'CLI delete must follow lock → delete → unlock order',
    ).toBe(true);

    // Facade lifecycle evidence: exactly one typed DELETE, lowercase object
    // URI, corrNr transport correlation, no lock/unlock, no activation.
    const facadeDeletes = requests.filter(
      (r) =>
        r.method === 'DELETE' &&
        r.url.startsWith('/sap/bc/adt/oo/classes/zcl_delete_parity_mcp'),
    );
    expect(facadeDeletes).toHaveLength(1);
    expect(facadeDeletes[0]?.url).toContain('corrNr=DEVK900001');
    expect(
      requests.some(
        (r) =>
          r.url.includes('zcl_delete_parity_mcp') && r.url.includes('_action='),
      ),
      'facade deletion must not take an editor lock',
    ).toBe(false);
    expect(
      requests.some((r) => r.url.includes('/sap/bc/adt/activation')),
      'facade deletion must never activate',
    ).toBe(false);
  });
});
