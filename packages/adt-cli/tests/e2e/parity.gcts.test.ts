/**
 * CLI + MCP parity tests for gCTS (E07).
 *
 * Each test drives the same logical operation through the CLI
 * (`adt gcts …`) and the MCP tool (`gcts_…`). Both paths hit the shared
 * in-process mock ADT server (`/sap/bc/cts_abapvcs/` routes) configured in
 * `@abapify/adt-fixtures/mock-server`.
 *
 * Facade parity below is transitive mock evidence: `sap_admin` typed gCTS
 * actions must exactly equal the fine-grained MCP tools, while the canonical
 * CLI commands already have their own fine-grained parity evidence in this
 * file. No live SAP validation is claimed. The CLI has no direct `repo get`
 * command; the existing `config list` comparison is the nearest CLI evidence
 * for repository metadata.
 */

import { describe, it, beforeAll, afterAll, expect } from 'vitest';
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
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '[' && ch !== '{') continue;
    try {
      return JSON.parse(text.slice(i)) as T;
    } catch {
      /* keep scanning */
    }
  }
  return undefined;
}

const RID = 'example-repo';

describe('parity: gcts', () => {
  let harness: AdtHarness;

  beforeAll(async () => {
    harness = await startAdtHarness({ toolSurface: 'both' });
  }, 30_000);

  afterAll(async () => {
    if (harness) await harness.stop();
  });

  it('list repos: CLI `gcts repo list --json` and MCP `gcts_list_repos`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'repo',
      'list',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliRepos = extractJson<Array<{ rid: string }>>(cli);
    expect(Array.isArray(cliRepos)).toBe(true);
    expect(cliRepos!.length).toBeGreaterThan(0);

    const mcp = await callMcpTool<Array<{ rid: string }>>(
      harness,
      'gcts_list_repos',
      {},
    );
    expect(mcp.isError).toBe(false);
    const cliRids = cliRepos!
      .map((r) => r.rid)
      .sort((a, b) => a.localeCompare(b));
    const mcpRids = mcp.json
      .map((r) => r.rid)
      .sort((a, b) => a.localeCompare(b));
    expect(cliRids).toEqual(mcpRids);
  });

  it('get repo: CLI `gcts config <rid> list --json` and MCP `gcts_get_repo`', async () => {
    // CLI has no direct `repo get`; `config list` fetches full repo metadata.
    const cli = await runCliCommand(harness, [
      'gcts',
      'config',
      RID,
      'list',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliConfig = extractJson<Array<{ key: string }>>(cli);
    expect(Array.isArray(cliConfig)).toBe(true);

    const mcp = await callMcpTool<{ rid: string; config?: unknown[] }>(
      harness,
      'gcts_get_repo',
      { rid: RID },
    );
    expect(mcp.isError).toBe(false);
    expect(mcp.json.rid).toBe(RID);
  });

  it('create repo: CLI `gcts repo create` and MCP `gcts_create_repo`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'repo',
      'create',
      'new-repo',
      'https://example.com/git/new-repo',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const cliJson = extractJson<{ repository?: { rid?: string } }>(cli);
    const mcp = await callMcpTool<{ rid?: string }>(
      harness,
      'gcts_create_repo',
      { rid: 'new-repo', url: 'https://example.com/git/new-repo' },
    );
    expect(mcp.isError).toBe(false);
    // Deliberate public-shape boundary: CLI `repo create --json` exposes the
    // full create envelope, while fine-grained MCP preserves its documented
    // compatibility projection `repository ?? result ?? full response`. The facade
    // is an exact alias of that fine-grained MCP output; neither public shape
    // is changed to fabricate cross-transport equality.
    expect(cliJson?.repository).toEqual(mcp.json);
  });

  it.each([
    { label: 'clone repo', operation: 'clone', tool: 'gcts_clone_repo' },
    { label: 'delete repo', operation: 'delete', tool: 'gcts_delete_repo' },
    { label: 'push repo', operation: 'push', tool: 'gcts_push' },
  ])(
    '$label: CLI `gcts repo $operation` and MCP `$tool` exact public output equality',
    async ({ operation, tool }) => {
      const cli = await runCliCommand(harness, [
        'gcts',
        'repo',
        operation,
        RID,
        '--json',
      ]);
      expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
      const cliJson = extractJson<Record<string, unknown>>(cli);

      const mcp = await callMcpTool<Record<string, unknown>>(harness, tool, {
        rid: RID,
      });
      expect(mcp.isError).toBe(false);
      // Static mutation fixtures are synthetic endpoint/output evidence only,
      // not live SAP or stateful git/repository mutation evidence.
      expect(cliJson).toEqual(mcp.json);
    },
  );

  it('pull repo: CLI `gcts repo pull` and MCP `gcts_pull` exact public output equality', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'repo',
      'pull',
      RID,
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliJson = extractJson<Record<string, unknown>>(cli);
    expect(cliJson?.toCommit).toBeTruthy();

    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'gcts_pull',
      { rid: RID },
    );
    expect(mcp.isError).toBe(false);
    expect(cliJson).toEqual(mcp.json);
  });

  it('list branches: CLI `gcts branch list --json -a` and MCP `gcts_list_branches`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'branch',
      'list',
      RID,
      '-a',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliBranches = extractJson<Array<{ name: string }>>(cli);
    expect(Array.isArray(cliBranches)).toBe(true);

    const mcp = await callMcpTool<Array<{ name: string }>>(
      harness,
      'gcts_list_branches',
      { rid: RID },
    );
    expect(mcp.isError).toBe(false);
    // MCP returns full list; CLI filtered by -a (all) returns the same.
    expect(mcp.json).toHaveLength(cliBranches!.length);
  });

  it('delete branch: CLI `gcts branch delete` and MCP `gcts_delete_branch` exact public output equality', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'branch',
      'delete',
      RID,
      'feature/cli-delete',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliJson = extractJson<Record<string, unknown>>(cli);

    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'gcts_delete_branch',
      { rid: RID, name: 'feature/cli-delete' },
    );
    expect(mcp.isError).toBe(false);
    // The current mock DELETE route is static and idempotent: it proves typed
    // endpoint and output parity only, not real branch state removal.
    expect(cliJson).toEqual(mcp.json);
  });

  it('create branch: CLI `gcts branch create` and MCP `gcts_create_branch`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'branch',
      'create',
      RID,
      'feature/cli',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliJson = extractJson<{ branch?: { name?: string } }>(cli);

    const mcp = await callMcpTool<{ name?: string }>(
      harness,
      'gcts_create_branch',
      { rid: RID, name: 'feature/mcp' },
    );
    expect(mcp.isError).toBe(false);
    expect(cliJson?.branch).toEqual(mcp.json);
  });

  it('switch branch: CLI `gcts branch switch` and MCP `gcts_switch_branch`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'branch',
      'switch',
      RID,
      'feature/cli',
      'main',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliJson = extractJson<{ result?: string }>(cli);

    const mcp = await callMcpTool<{ result?: string }>(
      harness,
      'gcts_switch_branch',
      { rid: RID, target: 'feature/mcp', currentBranch: 'main' },
    );
    expect(mcp.isError).toBe(false);
    expect(cliJson).toEqual(mcp.json);
  });

  it('checkout branch: CLI `gcts repo checkout` and MCP `gcts_checkout_branch`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'repo',
      'checkout',
      RID,
      'feature/cli',
      'main',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliJson = extractJson<{ result?: string }>(cli);

    const mcp = await callMcpTool<{ result?: string }>(
      harness,
      'gcts_checkout_branch',
      { rid: RID, branch: 'feature/mcp', currentBranch: 'main' },
    );
    expect(mcp.isError).toBe(false);
    expect(cliJson).toEqual(mcp.json);
  });

  it('commit: CLI `gcts commit <rid> -d PKG` and MCP `gcts_commit`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'commit',
      RID,
      '-d',
      'ZMOCK_PKG',
      '-m',
      'Commit from CLI',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'gcts_commit',
      { rid: RID, devc: 'ZMOCK_PKG', message: 'Commit from CLI' },
    );
    expect(mcp.isError).toBe(false);
    const cliJson = extractJson<Record<string, unknown>>(cli);
    // The static commit fixture gives exact public-shape equality when CLI and
    // MCP use the same input. It is synthetic endpoint/output evidence only,
    // not live SAP or stateful git-validation evidence.
    expect(cliJson).toEqual(mcp.json);
  });

  it('commit corrnr+devc conflict rejects on CLI and fine-grained MCP before execution', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'commit',
      RID,
      '-d',
      'ZMOCK_PKG',
      '--corrnr',
      'DEVK900001',
      '--json',
    ]);
    expect(cli.exitCode).toBe(1);
    expect(cli.stderr).toContain('--corrnr and --devc are mutually exclusive');

    const mcp = await callMcpTool<unknown>(harness, 'gcts_commit', {
      rid: RID,
      devc: 'ZMOCK_PKG',
      corrnr: 'DEVK900001',
    });
    expect(mcp.isError).toBe(true);
    expect(mcp.json).toBe(
      'gcts_commit failed: corrnr and devc are mutually exclusive',
    );
  });

  it.each([
    {
      label: 'corrnr',
      cliFlag: '--corrnr',
      cliMessage: '--corrnr must not be empty when supplied',
      mcpMessage: 'gcts_commit failed: corrnr must not be empty when supplied',
    },
    {
      label: 'devc',
      cliFlag: '--devc',
      cliMessage: '--devc must not be empty when supplied',
      mcpMessage: 'gcts_commit failed: devc must not be empty when supplied',
    },
  ])(
    'commit empty $label rejects on CLI and fine-grained MCP before execution',
    async ({ label, cliFlag, cliMessage, mcpMessage }) => {
      const cli = await runCliCommand(harness, [
        'gcts',
        'commit',
        RID,
        cliFlag,
        '',
        '--json',
      ]);
      expect(cli.exitCode).toBe(1);
      expect(cli.stderr).toContain(cliMessage);

      const mcp = await callMcpTool<unknown>(harness, 'gcts_commit', {
        rid: RID,
        [label]: '',
      });
      expect(mcp.isError).toBe(true);
      expect(mcp.json).toBe(mcpMessage);
    },
  );

  it('log: CLI `gcts log <rid> --json` and MCP `gcts_log`', async () => {
    const cli = await runCliCommand(harness, ['gcts', 'log', RID, '--json']);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);
    const cliCommits = extractJson<Array<{ id: string }>>(cli);
    expect(Array.isArray(cliCommits)).toBe(true);
    expect(cliCommits!.length).toBeGreaterThan(0);

    const mcp = await callMcpTool<Array<{ id: string }>>(harness, 'gcts_log', {
      rid: RID,
    });
    expect(mcp.isError).toBe(false);
    expect(mcp.json.map((c) => c.id)).toEqual(cliCommits!.map((c) => c.id));
  });

  it('config get: CLI `gcts config get VCS_TARGET_DIR` and MCP `gcts_config action=get`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'config',
      RID,
      'get',
      'VCS_TARGET_DIR',
      '--json',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<{ key?: string; value?: string }>(
      harness,
      'gcts_config',
      { rid: RID, action: 'get', key: 'VCS_TARGET_DIR' },
    );
    expect(mcp.isError).toBe(false);
    expect(mcp.json.key).toBe('VCS_TARGET_DIR');
  });

  it('facade typed gCTS actions exactly equal fine-grained MCP output through the shared mock', async () => {
    const cases = [
      ['gcts_list_repos', {}, 'gcts_list_repos'],
      ['gcts_get_repo', { rid: RID }, 'gcts_get_repo'],
      ['gcts_list_branches', { rid: RID }, 'gcts_list_branches'],
      ['gcts_log', { rid: RID }, 'gcts_log'],
      [
        'gcts_config',
        { rid: RID, action: 'get', key: 'VCS_TARGET_DIR' },
        'gcts_config_get',
      ],
      ['gcts_config', { rid: RID, action: 'list' }, 'gcts_config_list'],
      [
        'gcts_config',
        { rid: RID, action: 'set', key: 'MY_KEY', value: 'my-value' },
        'gcts_config_set',
      ],
      [
        'gcts_config',
        { rid: RID, action: 'unset', key: 'MY_KEY' },
        'gcts_config_unset',
      ],
      [
        'gcts_create_branch',
        { rid: RID, name: 'feature/facade-create' },
        'gcts_create_branch',
      ],
      [
        'gcts_checkout_branch',
        {
          rid: RID,
          branch: 'feature/facade-checkout',
          currentBranch: 'main',
        },
        'gcts_checkout_branch',
      ],
      [
        'gcts_switch_branch',
        {
          rid: RID,
          target: 'feature/facade-switch',
          currentBranch: 'main',
        },
        'gcts_switch_branch',
      ],
      [
        'gcts_create_repo',
        {
          rid: 'facade-new-repo',
          url: 'https://example.com/git/facade-new-repo',
        },
        'gcts_create_repo',
      ],
      ['gcts_clone_repo', { rid: RID }, 'gcts_clone_repo'],
      ['gcts_delete_repo', { rid: RID }, 'gcts_delete_repo'],
      ['gcts_pull', { rid: RID }, 'gcts_pull'],
      ['gcts_push', { rid: RID }, 'gcts_push'],
      [
        'gcts_delete_branch',
        { rid: RID, name: 'feature/facade-delete' },
        'gcts_delete_branch',
      ],
      ['gcts_commit', { rid: RID, corrnr: 'DEVK900001' }, 'gcts_commit'],
    ] as const;

    for (const [fineTool, args, facadeAction] of cases) {
      const fine = await callMcpTool(harness, fineTool, args);
      const facade = await callMcpTool(harness, 'sap_admin', {
        ...args,
        action: facadeAction,
      });
      expect(fine.isError, JSON.stringify(fine.json)).toBe(false);
      expect(facade.isError, JSON.stringify(facade.json)).toBe(false);
      expect(facade.json).toEqual(fine.json);
    }
  });

  it('config set: CLI `gcts config set KEY VALUE` and MCP `gcts_config action=set`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'config',
      RID,
      'set',
      'MY_KEY',
      'my-value',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'gcts_config',
      { rid: RID, action: 'set', key: 'MY_KEY', value: 'my-value' },
    );
    expect(mcp.isError).toBe(false);
  });

  it('config unset: CLI `gcts config unset KEY` and MCP `gcts_config action=unset`', async () => {
    const cli = await runCliCommand(harness, [
      'gcts',
      'config',
      RID,
      'unset',
      'MY_KEY',
    ]);
    expect(cli.exitCode, cli.stderr || cli.stdout).toBe(0);

    const mcp = await callMcpTool<Record<string, unknown>>(
      harness,
      'gcts_config',
      { rid: RID, action: 'unset', key: 'MY_KEY' },
    );
    expect(mcp.isError).toBe(false);
  });
});
