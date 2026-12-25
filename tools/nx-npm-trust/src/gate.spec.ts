// tools/nx-npm-trust/src/gate.spec.ts
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  applySkipMarker,
  buildInternalDependents,
  cascadeSkips,
  classifyCheck,
  enumerateProjects,
  isSoleNotOnNpm,
  parseCheckReport,
  runGate,
  type GateOptions,
  type GateProject,
  type RunCheckResult,
} from './gate';

let workspace: string;

function pkgDir(name: string): string {
  return join(workspace, 'packages', name);
}

function writePkg(
  name: string,
  extra: Record<string, unknown> = {},
  deps: Record<string, string> = {},
): void {
  const dir = pkgDir(name);
  // codacy-disable-next-line
  mkdirSync(dir, { recursive: true });
  // codacy-disable-next-line
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name,
        version: '1.0.0',
        ...extra,
        ...(Object.keys(deps).length > 0 ? { dependencies: deps } : {}),
      },
      null,
      2,
    ) + '\n',
    'utf-8',
  );
}

function checkResult(problems: string[], exists?: boolean): RunCheckResult {
  const report = {
    name: 'irrelevant',
    checks: { exists: exists ?? problems.length === 0 },
    problems,
  };
  return {
    code: problems.length === 0 ? 0 : 1,
    stdout: `✓ summary line\n${`__NPM_CHECK_JSON__ ${JSON.stringify(report)}`}\n`,
    stderr: '',
  };
}

function writeNestedPkg(relUnderPackages: string, name: string): void {
  const dir = join(workspace, 'packages', relUnderPackages);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name, version: '1.0.0' }, null, 2) + '\n',
    'utf-8',
  );
}

function reportLine(problems: string[]): RunCheckResult {
  return checkResult(problems);
}

const NOT_ON_NPM =
  'not on npm — OIDC trusted publishing cannot create a package; bootstrap the package first (`prepare-for-publish`, needs npm login + 2FA)';
const PACK_EMPTY =
  'npm pack would ship no dist/ files — run the build first, otherwise the tarball is empty';
const HYGIENE = 'publishConfig.access missing (run with --fix)';

function stubRunCheck(
  outcomes: Record<string, RunCheckResult>,
): GateOptions['runCheck'] {
  return async (project: GateProject) =>
    outcomes[project.project] ??
    reportLine([`unexpected check run for ${project.project}`]);
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'npm-trust-gate-'));
});

afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('parseCheckReport', () => {
  it('extracts the structured report line', () => {
    const stdout = `✗ pkg@1.0.0 [ci-gate] — not on npm\n__NPM_CHECK_JSON__ ${JSON.stringify({ problems: ['boom'] })}\n`;
    expect(parseCheckReport(stdout)).toEqual({ problems: ['boom'] });
  });

  it('returns null when no report line is present', () => {
    expect(parseCheckReport('just human output\n')).toBeNull();
  });

  it('returns null for a corrupt report line', () => {
    expect(parseCheckReport('__NPM_CHECK_JSON__ {not json')).toBeNull();
  });
});

describe('classifyCheck', () => {
  it('is ready when the report has no problems', () => {
    expect(classifyCheck(reportLine([]))).toEqual({
      ready: true,
      problems: [],
      exists: true,
    });
  });

  it('is not ready and carries the problems otherwise', () => {
    const outcome = classifyCheck(reportLine(['not on npm']));
    expect(outcome.ready).toBe(false);
    expect(outcome.problems).toEqual(['not on npm']);
    expect(outcome.exists).toBe(false);
  });

  it('treats a missing report as a problem (crashed check)', () => {
    const outcome = classifyCheck({
      code: 2,
      stdout: '',
      stderr: 'spawn boom',
    });
    expect(outcome.ready).toBe(false);
    expect(outcome.problems[0]).toContain('no report');
    expect(outcome.problems[0]).toContain('spawn boom');
  });
});

describe('isSoleNotOnNpm', () => {
  it('is true only for a confirmed-absent package whose sole problem is not-on-npm', () => {
    expect(isSoleNotOnNpm(classifyCheck(reportLine([NOT_ON_NPM])))).toBe(true);
  });

  it('is false for any other single problem, even with exists=false', () => {
    expect(
      isSoleNotOnNpm(classifyCheck(checkResult([PACK_EMPTY], false))),
    ).toBe(false);
    expect(
      isSoleNotOnNpm(
        classifyCheck({
          code: 2,
          stdout: '',
          stderr: 'spawn boom',
        }),
      ),
    ).toBe(false);
  });

  it('is false when not-on-npm is combined with any other problem', () => {
    expect(
      isSoleNotOnNpm(
        classifyCheck(checkResult([NOT_ON_NPM, PACK_EMPTY], false)),
      ),
    ).toBe(false);
  });

  it('is false when the existence probe could not confirm absence', () => {
    // Guard against wording drift: the report must say exists=false, not
    // just carry a problem that happens to mention npm.
    expect(
      isSoleNotOnNpm(
        classifyCheck(checkResult(['not on npm — weird wording'], true)),
      ),
    ).toBe(false);
  });
});

describe('applySkipMarker', () => {
  it('sets private and an explicit nx-release-publish target', () => {
    const pkgPath = join(pkgDir('a'), 'package.json');
    writePkg('a');
    applySkipMarker(pkgPath);
    // codacy-disable-next-line
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    expect(pkg.private).toBe(true);
    expect(pkg.nx.targets['nx-release-publish']).toEqual({
      executor: '@nx/js:release-publish',
      dependsOn: ['build'],
    });
    // 2-space indent + trailing newline, like the rest of the monorepo.
    // codacy-disable-next-line
    expect(readFileSync(pkgPath, 'utf-8')).toMatch(/\n\}\n$/);
  });

  it('preserves existing nx fields and is idempotent', () => {
    const pkgPath = join(pkgDir('a'), 'package.json');
    writePkg('a', {
      nx: { name: 'a', targets: { custom: { command: 'echo' } } },
    });
    applySkipMarker(pkgPath);
    applySkipMarker(pkgPath);
    // codacy-disable-next-line
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    expect(pkg.nx.name).toBe('a');
    expect(pkg.nx.targets.custom).toEqual({ command: 'echo' });
    expect(Object.keys(pkg.nx.targets)).toEqual([
      'custom',
      'nx-release-publish',
    ]);
  });
});

describe('enumerateProjects', () => {
  it('lists named non-private packages and honours project.json names', () => {
    writePkg('a');
    writePkg('b', { private: true }); // skipped: private
    // nameless manifests are skipped (check.ts would flag them anyway)
    // codacy-disable-next-line
    mkdirSync(pkgDir('c'), { recursive: true });
    // codacy-disable-next-line
    writeFileSync(
      join(pkgDir('c'), 'package.json'),
      JSON.stringify({ version: '1.0.0' }, null, 2),
    );
    // project.json name wins over the directory name
    writePkg('d');
    // codacy-disable-next-line
    writeFileSync(
      join(pkgDir('d'), 'project.json'),
      JSON.stringify({ name: 'd-project' }, null, 2),
    );
    const projects = enumerateProjects(workspace);
    expect(projects.map((p) => p.project).sort()).toEqual(['a', 'd-project']);
    expect(projects.map((p) => p.packageName).sort()).toEqual(['a', 'd']);
  });

  it('returns [] for a missing packages dir', () => {
    expect(enumerateProjects(join(workspace, 'nowhere'))).toEqual([]);
  });

  it('enumerates nested publishable packages like the plugin glob does', () => {
    writePkg('top');
    // Nested under a group directory — the plugin matches **/package.json.
    // codacy-disable-next-line
    mkdirSync(join(pkgDir('group'), 'nested'), { recursive: true });
    // codacy-disable-next-line
    writeFileSync(
      join(pkgDir('group'), 'nested', 'package.json'),
      JSON.stringify({ name: '@abapify/nested', version: '1.0.0' }, null, 2),
    );
    // node_modules manifests must stay excluded.
    // codacy-disable-next-line
    mkdirSync(join(pkgDir('top'), 'node_modules', 'dep'), { recursive: true });
    // codacy-disable-next-line
    writeFileSync(
      join(pkgDir('top'), 'node_modules', 'dep', 'package.json'),
      JSON.stringify({ name: 'extraneous', version: '1.0.0' }, null, 2),
    );
    const projects = enumerateProjects(workspace);
    expect(projects.map((p) => p.project).sort()).toEqual(['nested', 'top']);
  });
});

describe('cascadeSkips', () => {
  it('propagates skips transitively over reverse dependency edges', () => {
    // Project and package names deliberately differ (the graph must be
    // keyed by project name while matching happens on package names).
    const dependents = buildInternalDependents([
      {
        project: 'proj-a',
        packageName: 'pkg-a',
        root: '',
        pkgPath: '',
        pkg: { name: 'pkg-a', dependencies: { 'pkg-b': '1.0.0' } },
      },
      {
        project: 'proj-b',
        packageName: 'pkg-b',
        root: '',
        pkgPath: '',
        pkg: {
          name: 'pkg-b',
          dependencies: { 'pkg-c': '1.0.0', external: '^1' },
        },
      },
      {
        project: 'proj-c',
        packageName: 'pkg-c',
        root: '',
        pkgPath: '',
        pkg: { name: 'pkg-c' },
      },
      {
        project: 'proj-d',
        packageName: 'pkg-d',
        root: '',
        pkgPath: '',
        pkg: { name: 'pkg-d' },
      },
    ]);
    const direct = new Set(['proj-c']);
    const skipped = cascadeSkips(direct, dependents);
    expect([...skipped.keys()].sort()).toEqual(['proj-a', 'proj-b', 'proj-c']);
    expect(skipped.get('proj-b')).toEqual(['proj-c']);
    expect(skipped.get('proj-a')).toEqual(['proj-b']);
    expect(skipped.get('proj-c')).toEqual([]);
  });
});

describe('discovery failures', () => {
  // Root ignores permission bits, so an unreadable-dir fixture only fails
  // reliably when running unprivileged (as CI does).
  const itUnlessRoot = process.getuid?.() === 0 ? it.skip : it;

  it('rejects duplicate project ids with both paths', () => {
    writeNestedPkg('one/core', '@abapify/core');
    writeNestedPkg('two/core', '@abapify/core');
    expect(() => enumerateProjects(workspace)).toThrow(
      /duplicate nx project id 'core'/,
    );
    expect(() => enumerateProjects(workspace)).toThrow(/one\/core/);
    expect(() => enumerateProjects(workspace)).toThrow(/two\/core/);
  });

  it('fails the gate on duplicate project ids before any check runs', async () => {
    writeNestedPkg('one/core', '@abapify/core');
    writeNestedPkg('two/core', '@abapify/core');
    const checked: string[] = [];
    const result = await runGate({
      workspaceRoot: workspace,
      runCheck: async (project) => {
        checked.push(project.project);
        return reportLine([]);
      },
      log: () => undefined,
    });
    expect(result.exitCode).toBe(1);
    expect(checked).toEqual([]); // discovery aborts before any check
    expect(result.blocking).toEqual([]);
    expect(result.mutated).toEqual([]);
  });

  itUnlessRoot(
    'fails the gate when a package subtree is unreadable',
    async () => {
      const locked = join(workspace, 'packages', 'locked');
      mkdirSync(join(locked, 'inner'), { recursive: true });
      writeFileSync(
        join(locked, 'inner', 'package.json'),
        JSON.stringify({ name: '@abapify/locked', version: '1.0.0' }, null, 2),
      );
      // A readable sibling keeps the gate non-empty: under the old
      // silent-skip behavior the locked subtree vanished, the sibling alone
      // was ready, and the gate still exited 0 — masking the bug. With the
      // fix the discovery error propagates and the gate exits 1.
      writePkg('unlocked');
      chmodSync(locked, 0o000);
      try {
        const result = await runGate({
          workspaceRoot: workspace,
          runCheck: async () => reportLine([]),
          log: () => undefined,
        });
        expect(result.exitCode).toBe(1);
        expect(result.ready).toEqual([]);
        expect(result.mutated).toEqual([]);
      } finally {
        chmodSync(locked, 0o700);
      }
    },
  );
});

describe('runGate', () => {
  const base = (over: Partial<GateOptions> = {}): GateOptions => ({
    workspaceRoot: workspace,
    runCheck: stubRunCheck({}),
    log: () => undefined,
    ...over,
  });

  it('passes with exit 0 and no mutations when every package is ready', async () => {
    writePkg('a');
    writePkg('b');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({ a: reportLine([]), b: reportLine([]) }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.ready.map((p) => p.project).sort()).toEqual(['a', 'b']);
    expect(result.skipped).toEqual([]);
    expect(result.blocking).toEqual([]);
    expect(result.mutated).toEqual([]);
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('a'), 'package.json'), 'utf-8')),
    ).not.toHaveProperty('private', true);
  });

  it('skips (and marks private) a sole not-on-npm leaf but keeps exit 0', async () => {
    writePkg('a');
    writePkg('b');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({
          a: reportLine([NOT_ON_NPM]),
          b: reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.ready.map((p) => p.project)).toEqual(['b']);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toMatchObject({
      project: 'a',
      problems: [NOT_ON_NPM],
      blockedBy: [],
    });
    expect(result.blocking).toEqual([]);
    expect(result.mutated).toHaveLength(1);
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('a'), 'package.json'), 'utf-8')),
    ).toMatchObject({ private: true });
  });

  it('fails with exit 1 when an EXISTING package fails pack-check, even with ready packages', async () => {
    writePkg('bad');
    writePkg('good');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({
          // On npm (exists=true) but the tarball would be empty.
          bad: checkResult([PACK_EMPTY], true),
          good: reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.blocking).toHaveLength(1);
    expect(result.blocking[0]).toMatchObject({
      project: 'bad',
      problems: [PACK_EMPTY],
    });
    expect(result.ready.map((p) => p.project)).toEqual(['good']);
    // A failing gate mutates nothing.
    expect(result.mutated).toEqual([]);
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('bad'), 'package.json'), 'utf-8')),
    ).not.toHaveProperty('private');
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('good'), 'package.json'), 'utf-8')),
    ).not.toHaveProperty('private');
  });

  it('fails with exit 1 when an EXISTING package has a manifest-hygiene problem', async () => {
    writePkg('bad');
    writePkg('good');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({
          bad: checkResult([HYGIENE], true),
          good: reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.blocking).toHaveLength(1);
    expect(result.blocking[0]).toMatchObject({
      project: 'bad',
      problems: [HYGIENE],
    });
    expect(result.skipped).toEqual([]);
  });

  it('fails with exit 1 when not-on-npm is combined with any other problem', async () => {
    writePkg('bad');
    writePkg('good');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({
          // gcts-blob before a build: absent from npm AND no dist/.
          bad: checkResult([NOT_ON_NPM, PACK_EMPTY], false),
          good: reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.blocking).toHaveLength(1);
    expect(result.blocking[0]).toMatchObject({ project: 'bad' });
    expect(result.skipped).toEqual([]);
  });

  it('cascades the skip to internal dependents of a not-ready package', async () => {
    writePkg('dep');
    writePkg('app', {}, { dep: '1.0.0' });
    writePkg('unrelated');
    const result = await runGate(
      base({
        runCheck: async (project) =>
          project.project === 'dep' ? reportLine([NOT_ON_NPM]) : reportLine([]),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.ready.map((p) => p.project)).toEqual(['unrelated']);
    const byId = new Map(result.skipped.map((s) => [s.project, s]));
    expect(byId.get('dep')).toMatchObject({ blockedBy: [] });
    expect(byId.get('app')).toMatchObject({ blockedBy: ['dep'] });
    expect(byId.get('app')?.problems).toEqual([]);
    // Both the failing package and its dependent are marked private.
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('app'), 'package.json'), 'utf-8')),
    ).toMatchObject({ private: true });
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('dep'), 'package.json'), 'utf-8')),
    ).toMatchObject({ private: true });
  });

  it('cascades skips when the package name differs from the project name', async () => {
    // Scoped package names differ from Nx project names (the real shape
    // of this monorepo): the dependency graph must match manifests on
    // package names while skipping on project names.
    writePkg('dep', { name: '@abapify/dep' });
    writePkg('app', { name: '@abapify/app' }, { '@abapify/dep': '1.0.0' });
    writePkg('unrelated', { name: '@abapify/unrelated' });
    const result = await runGate(
      base({
        runCheck: async (project) =>
          project.project === 'dep' ? reportLine([NOT_ON_NPM]) : reportLine([]),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.ready.map((p) => p.project)).toEqual(['unrelated']);
    const byId = new Map(result.skipped.map((s) => [s.project, s]));
    expect(byId.get('dep')).toMatchObject({ blockedBy: [] });
    expect(byId.get('app')).toMatchObject({ blockedBy: ['dep'] });
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('app'), 'package.json'), 'utf-8')),
    ).toMatchObject({ private: true });
  });

  it('fails with exit 1 when every package has blocking problems', async () => {
    writePkg('a');
    writePkg('b');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({
          a: checkResult([PACK_EMPTY], true),
          b: checkResult([HYGIENE], true),
        }),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.blocking).toHaveLength(2);
    expect(result.skipped).toEqual([]);
    expect(result.mutated).toEqual([]);
  });

  it('fails with exit 1 when no package is ready', async () => {
    writePkg('a');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({ a: reportLine([NOT_ON_NPM]) }),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.ready).toEqual([]);
    expect(result.skipped[0]).toMatchObject({ project: 'a', blockedBy: [] });
    expect(result.blocking).toEqual([]);
  });

  it('treats a crashed check as a blocking problem, not a skip', async () => {
    writePkg('a');
    writePkg('ready-pkg');
    const result = await runGate(
      base({
        runCheck: async (project) =>
          project.project === 'a'
            ? { code: 2, stdout: '', stderr: 'spawn failed' }
            : reportLine([]),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.blocking).toHaveLength(1);
    expect(result.blocking[0]).toMatchObject({ project: 'a' });
    expect(result.blocking[0]?.problems[0]).toContain('no report');
    expect(result.skipped).toEqual([]);
    expect(result.mutated).toEqual([]);
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('a'), 'package.json'), 'utf-8')),
    ).not.toHaveProperty('private');
  });

  it('dry-run reports skips without mutating package.json', async () => {
    writePkg('a');
    writePkg('b');
    const result = await runGate(
      base({
        dryRun: true,
        runCheck: stubRunCheck({
          a: reportLine([NOT_ON_NPM]),
          b: reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.mutated).toEqual([]);
    expect(
      // codacy-disable-next-line
      JSON.parse(readFileSync(join(pkgDir('a'), 'package.json'), 'utf-8')),
    ).not.toHaveProperty('private');
  });

  it('writes the skipped project names to the skip list file', async () => {
    writePkg('skip-me');
    writePkg('ship-me');
    const skipFile = join(workspace, 'skips.txt');
    const result = await runGate(
      base({
        skipListFile: skipFile,
        runCheck: stubRunCheck({
          'skip-me': reportLine([NOT_ON_NPM]),
          'ship-me': reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(readFileSync(skipFile, 'utf-8')).toBe('skip-me\n');
  });

  it('fails with exit 1 when no publishable packages exist', async () => {
    const result = await runGate(base());
    expect(result.exitCode).toBe(1);
  });
});
