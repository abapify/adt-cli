/**
 * CLI + MCP parity tests for miscellaneous operations:
 * syntax check, OSQL query, ABAP run, user lookup, lock/unlock,
 * source get/put, system info, discovery.
 *
 * Parameter names in some MCP tools differ from the task spec –
 * tests use the actual tool parameter names (e.g. `query`/`maxRows`
 * for `run_query`, `sourceCode` for `update_source`, single-object
 * `objectName`/`objectType` for `check_syntax`).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  startAdtHarness,
  runCliCommand,
  callMcpTool,
  type AdtHarness,
} from './index';

describe('CLI + MCP parity (misc)', () => {
  let harness: AdtHarness;

  beforeAll(async () => {
    harness = await startAdtHarness({ toolSurface: 'both' });
  }, 30_000);

  afterAll(async () => {
    if (harness) await harness.stop();
  });

  // ── Syntax check ────────────────────────────────────────────────────────

  it('syntax check (single object, CLAS) — CLI', async () => {
    const res = await runCliCommand(harness, [
      'check',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
    ]);
    expect(res.exitCode).toBe(0);
  });

  it('syntax check (single object, CLAS) — MCP', async () => {
    const res = await callMcpTool<{
      hasErrors: boolean;
      hasWarnings: boolean;
    }>(harness, 'check_syntax', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    expect(res.isError).toBe(false);
    expect(typeof res.json.hasErrors).toBe('boolean');
  });

  it('syntax check (package) — CLI', async () => {
    const res = await runCliCommand(harness, ['check', '--package', '$TMP']);
    expect(res.exitCode).toBe(0);
  });

  it.todo(
    'syntax check (package) — MCP: check_syntax tool has no packageName parameter',
  );

  // ── Data preview OSQL ───────────────────────────────────────────────────

  it('run OSQL query — CLI', async () => {
    // CLI flag is --rows (not --row-count)
    const res = await runCliCommand(harness, [
      'datapreview',
      'osql',
      'SELECT * FROM t000',
      '--rows',
      '10',
    ]);
    expect(res.exitCode).toBe(0);
  });

  it('run OSQL query — MCP', async () => {
    // MCP tool params are `query` and `maxRows` (not sql/rowCount)
    const res = await callMcpTool(harness, 'run_query', {
      query: 'SELECT * FROM t000',
      maxRows: 10,
    });
    expect(res.isError).toBe(false);
  });

  // ── ABAP run ────────────────────────────────────────────────────────────

  it('abap run — CLI', async () => {
    // Write a minimal ABAP snippet to a tmp file; CLI wraps it in an
    // IF_OO_ADT_CLASSRUN template, then drives create → lock → PUT → unlock
    // → activate → classrun POST → delete against the mock.
    const dir = mkdtempSync(join(tmpdir(), 'adt-run-'));
    const file = join(dir, 'snippet.abap');
    writeFileSync(file, `out->write( 'hello from mock' ).\n`, 'utf8');
    const res = await runCliCommand(harness, ['abap', 'run', file]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
  });

  it('abap run — MCP', async () => {
    const res = await callMcpTool<{ className: string; output: string }>(
      harness,
      'run_abap',
      {
        source: `out->write( 'hello from mock' ).`,
        className: 'ZCL_PARITY_RUN',
      },
    );
    expect(res.isError, JSON.stringify(res.json)).toBe(false);
    expect(typeof res.json.className).toBe('string');
  });

  // ── User lookup ─────────────────────────────────────────────────────────

  it('current user — CLI', async () => {
    const res = await runCliCommand(harness, ['user']);
    expect(res.exitCode).toBe(0);
  });

  it('current user — MCP', async () => {
    const res = await callMcpTool<{ mode: string }>(harness, 'lookup_user', {});
    expect(res.isError).toBe(false);
    expect(res.json.mode).toBe('current');
  });

  it('get user by name — CLI', async () => {
    const res = await runCliCommand(harness, ['user', 'DEVELOPER']);
    expect(res.exitCode).toBe(0);
  });

  it('get user by name — MCP', async () => {
    const res = await callMcpTool<{ mode: string }>(harness, 'lookup_user', {
      query: 'DEVELOPER',
    });
    expect(res.isError).toBe(false);
    expect(res.json.mode).toBe('exact');
  });

  it('search users — CLI', async () => {
    const res = await runCliCommand(harness, ['user', 'DEV*']);
    expect(res.exitCode).toBe(0);
  });

  it('search users — MCP', async () => {
    const res = await callMcpTool<{ mode: string }>(harness, 'lookup_user', {
      query: 'DEV*',
    });
    expect(res.isError).toBe(false);
    expect(res.json.mode).toBe('search');
  });

  // ── Lock / Unlock sequence (MCP) ────────────────────────────────────────

  it('lock then unlock object — MCP', async () => {
    const lockRes = await callMcpTool<{
      status: string;
      lockHandle: string;
    }>(harness, 'lock_object', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    expect(lockRes.isError).toBe(false);
    expect(lockRes.json.status).toBe('locked');
    expect(typeof lockRes.json.lockHandle).toBe('string');
    expect(lockRes.json.lockHandle.length).toBeGreaterThan(0);

    const unlockRes = await callMcpTool<{ status: string }>(
      harness,
      'unlock_object',
      {
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        lockHandle: lockRes.json.lockHandle,
      },
    );
    expect(unlockRes.isError).toBe(false);
    expect(unlockRes.json.status).toBe('unlocked');
  });

  it('rejects a second lock for the same object until the original handle unlocks it', async () => {
    const first = await callMcpTool<{
      status: string;
      lockHandle: string;
    }>(harness, 'lock_object', {
      objectName: 'ZCL_LOCK_CONFLICT',
      objectType: 'CLAS',
    });
    expect(first.isError).toBe(false);

    const second = await callMcpTool(harness, 'lock_object', {
      objectName: 'ZCL_LOCK_CONFLICT',
      objectType: 'CLAS',
    });
    expect(second.isError).toBe(true);

    const unlock = await callMcpTool<{ status: string }>(
      harness,
      'unlock_object',
      {
        objectName: 'ZCL_LOCK_CONFLICT',
        objectType: 'CLAS',
        lockHandle: first.json.lockHandle,
      },
    );
    expect(unlock.isError).toBe(false);
  });

  // ── Lock / Unlock sequence (CLI) ────────────────────────────────────────

  it('lock then unlock object — CLI', async () => {
    // Use a unique name so we don't collide with the MCP test's persisted handle
    const lockRes = await runCliCommand(harness, [
      'lock',
      'ZCL_CLI_EXAMPLE',
      '--type',
      'CLAS',
    ]);
    expect(lockRes.exitCode, lockRes.stderr || lockRes.stdout).toBe(0);

    // The harness injects an in-memory ADK context, so pass the handle emitted
    // by `lock` explicitly. Production uses FileLockStore for the same value;
    // a second LOCK must never be used to guess a lost handle.
    const handle = /🔑 Handle: ([^\s]+)/.exec(lockRes.stdout)?.[1];
    expect(handle).toBeTruthy();
    const unlockRes = await runCliCommand(harness, [
      'unlock',
      'ZCL_CLI_EXAMPLE',
      '--type',
      'CLAS',
      '--lock-handle',
      handle!,
    ]);
    expect(unlockRes.exitCode, unlockRes.stderr || unlockRes.stdout).toBe(0);
  });

  // ── Source get ──────────────────────────────────────────────────────────

  it('source get — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
    ]);
    expect(res.exitCode).toBe(0);
    expect(res.stdout.length).toBeGreaterThan(0);
  });

  it('source get — MCP', async () => {
    const res = await callMcpTool<{ source: string }>(harness, 'get_source', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    expect(res.isError).toBe(false);
    expect(typeof res.json.source).toBe('string');
    expect(res.json.source.length).toBeGreaterThan(0);
  });

  it('source get with class include — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--include',
      'testclasses',
    ]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
    expect(res.stdout).toContain('ltc_example');
  });

  it('source get with method list — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--method',
      '*',
      '--json',
    ]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
    const json = JSON.parse(res.stdout);
    expect(json.methods).toContain('DO_SOMETHING');
  });

  it('source get with single method — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--method',
      'do_something',
      '--json',
    ]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
    const json = JSON.parse(res.stdout);
    expect(json.source).toContain('METHOD DO_SOMETHING.');
  });

  it('source get with grep — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--grep',
      'do_something',
      '--json',
    ]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
    const json = JSON.parse(res.stdout);
    expect(json.matchCount).toBeGreaterThan(0);
  });

  it('source get with grep returns method context — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--grep',
      'do_something',
      '--json',
    ]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
    const json = JSON.parse(res.stdout) as {
      matchCount: number;
      methodContext?: Array<{
        line: number;
        text: string;
        method?: string;
        include?: string;
        class?: string;
      }>;
    };
    expect(json.methodContext).toBeDefined();
    expect(Array.isArray(json.methodContext)).toBe(true);
    const match = json.methodContext?.find((m) => m.method === 'DO_SOMETHING');
    expect(match).toBeDefined();
    expect(match?.class?.toLowerCase()).toBe('zcl_example');
    expect(match?.include).toBe('implementations');
  });

  it('source get with max-bytes — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--max-bytes',
      '100000',
      '--json',
    ]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
    const json = JSON.parse(res.stdout);
    expect(json.bytes).toBeLessThanOrEqual(100000);
  });

  it('source get with structured format — CLI', async () => {
    const res = await runCliCommand(harness, [
      'source',
      'get',
      'ZCL_EXAMPLE',
      '--type',
      'CLAS',
      '--format',
      'structured',
    ]);
    expect(res.exitCode, res.stderr || res.stdout).toBe(0);
    const json = JSON.parse(res.stdout);
    expect(Array.isArray(json.includes)).toBe(true);
    expect(json.methods).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'DO_SOMETHING' }),
      ]),
    );
  });

  // ── Source put ──────────────────────────────────────────────────────────

  it('source put — CLI', async () => {
    // CLI requires a file path (no --content flag), so write a tmp file.
    const dir = mkdtempSync(join(tmpdir(), 'adt-cli-parity-'));
    const file = join(dir, 'zcl_example.abap');
    writeFileSync(
      file,
      'CLASS zcl_example IMPLEMENTATION.\nENDCLASS.\n',
      'utf8',
    );
    const res = await runCliCommand(harness, [
      'source',
      'put',
      'ZCL_PUT_EXAMPLE',
      file,
      '--type',
      'CLAS',
    ]);
    expect(res.exitCode).toBe(0);
  });

  it('source put evaluates the SAP-returned parent correlation before mutation — CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'adt-cli-effective-scope-'));
    const file = join(dir, 'zcl_put_effective.abap');
    const source = 'CLASS zcl_put_effective IMPLEMENTATION.\nENDCLASS.\n';
    writeFileSync(file, source, 'utf8');

    const env = {
      ADT_WRITE_SAFETY_READ_ONLY: 'false',
      ADT_WRITE_SAFETY_ALLOW_WRITES: 'true',
      ADT_WRITE_SAFETY_DENY_TRANSPORTS: 'DEVK900001',
    } as const;
    const saved = new Map<string, string | undefined>();
    for (const key of Object.keys(env)) {
      saved.set(key, process.env[key]);
      process.env[key] = env[key as keyof typeof env];
    }

    let denied;
    try {
      denied = await runCliCommand(harness, [
        'source',
        'put',
        'ZCL_PUT_EFFECTIVE',
        file,
        '--type',
        'CLAS',
        '--transport',
        'DEVK900002',
        '--json',
      ]);
    } finally {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }

    expect(denied.exitCode).toBe(1);
    expect(denied.stderr).toContain('WRITE_SAFETY_TRANSPORT_DENIED');
    expect(denied.stderr).not.toContain('DEVK900001');
    expect(denied.stderr).not.toContain('DEVK900002');
    expect(denied.stderr).not.toContain('ZCL_PUT_EFFECTIVE');
    expect(denied.stderr).not.toContain(source);

    // The lock needed for correlation discovery must still be released after
    // the pre-dispatch mutation denial.
    const followUp = await runCliCommand(harness, [
      'source',
      'put',
      'ZCL_PUT_EFFECTIVE',
      file,
      '--type',
      'CLAS',
      '--json',
    ]);
    expect(followUp.exitCode, followUp.stderr).toBe(0);
  });

  it('source put — MCP', async () => {
    // MCP update_source parameter is `sourceCode` (not `source`)
    const res = await callMcpTool<{ status: string }>(
      harness,
      'update_source',
      {
        objectName: 'ZCL_PUT_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example IMPLEMENTATION.\nENDCLASS.\n',
      },
    );
    expect(res.isError).toBe(false);
    expect(res.json.status).toBe('updated');
  });

  // ── System info ─────────────────────────────────────────────────────────
  // CLI `info`/`discovery` output is human-oriented stdout, while MCP tools
  // return JSON text payloads. These tests prove same-mock behavioral success
  // and exact fine-grained/facade MCP JSON parity, not exact CLI stdout JSON.

  it('system info — CLI', async () => {
    const res = await runCliCommand(harness, ['info']);
    expect(res.exitCode).toBe(0);
    expect(res.stdout.length).toBeGreaterThan(0);
  });

  it('system info — MCP', async () => {
    const res = await callMcpTool(harness, 'system_info', {});
    expect(res.isError).toBe(false);
  });

  it('system info — sap_admin facade exact MCP JSON parity', async () => {
    const fine = await callMcpTool(harness, 'system_info', {});
    const facade = await callMcpTool(harness, 'sap_admin', {
      action: 'system_info',
    });
    expect(fine.isError).toBe(false);
    expect(facade.isError).toBe(false);
    expect(facade.json).toEqual(fine.json);

    const fineSystem = await callMcpTool(harness, 'system_info', {
      scope: 'system',
    });
    const facadeSystem = await callMcpTool(harness, 'sap_admin', {
      action: 'system_info',
      scope: 'system',
    });
    expect(fineSystem.isError).toBe(false);
    expect(facadeSystem.isError).toBe(false);
    expect(facadeSystem.json).toEqual(fineSystem.json);
  });

  // ── Discovery ───────────────────────────────────────────────────────────

  it('discovery — CLI', async () => {
    const res = await runCliCommand(harness, ['discovery']);
    expect(res.exitCode).toBe(0);
    expect(res.stdout.length).toBeGreaterThan(0);
  });

  it('discovery — MCP', async () => {
    const res = await callMcpTool(harness, 'discovery', {});
    expect(res.isError).toBe(false);
  });

  it('discovery — sap_admin facade exact MCP JSON parity', async () => {
    // CLI output is human-oriented; this parity boundary compares exact MCP
    // JSON between the fine-grained compatibility tool and facade action.
    const fine = await callMcpTool(harness, 'discovery', {});
    const facade = await callMcpTool(harness, 'sap_admin', {
      action: 'discovery',
    });
    expect(fine.isError).toBe(false);
    expect(facade.isError).toBe(false);
    expect(facade.json).toEqual(fine.json);
    expect(facade.json).toHaveProperty('workspaces');

    const fineFiltered = await callMcpTool(harness, 'discovery', {
      filter: 'CTS',
    });
    const facadeFiltered = await callMcpTool(harness, 'sap_admin', {
      action: 'discovery',
      filter: 'CTS',
    });
    expect(fineFiltered.isError).toBe(false);
    expect(facadeFiltered.isError).toBe(false);
    expect(facadeFiltered.json).toEqual(fineFiltered.json);
    expect(Array.isArray(facadeFiltered.json)).toBe(true);
  });
});
