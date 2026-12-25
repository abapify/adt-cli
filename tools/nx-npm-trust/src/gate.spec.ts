// tools/nx-npm-trust/src/gate.spec.ts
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
  applySkipMarker,
  buildInternalDependents,
  cascadeSkips,
  classifyCheck,
  enumerateProjects,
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
  mkdirSync(dir, { recursive: true });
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

function reportLine(problems: string[]): RunCheckResult {
  const report = {
    name: 'irrelevant',
    checks: { exists: problems.length === 0 },
    problems,
  };
  return {
    code: problems.length === 0 ? 0 : 1,
    stdout: `✓ summary line\n${`__NPM_CHECK_JSON__ ${JSON.stringify(report)}`}\n`,
    stderr: '',
  };
}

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
    });
  });

  it('is not ready and carries the problems otherwise', () => {
    const outcome = classifyCheck(reportLine(['not on npm']));
    expect(outcome.ready).toBe(false);
    expect(outcome.problems).toEqual(['not on npm']);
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

describe('applySkipMarker', () => {
  it('sets private and an explicit nx-release-publish target', () => {
    const pkgPath = join(pkgDir('a'), 'package.json');
    writePkg('a');
    applySkipMarker(pkgPath);
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    expect(pkg.private).toBe(true);
    expect(pkg.nx.targets['nx-release-publish']).toEqual({
      executor: '@nx/js:release-publish',
      dependsOn: ['build'],
    });
    // 2-space indent + trailing newline, like the rest of the monorepo.
    expect(readFileSync(pkgPath, 'utf-8')).toMatch(/\n\}\n$/);
  });

  it('preserves existing nx fields and is idempotent', () => {
    const pkgPath = join(pkgDir('a'), 'package.json');
    writePkg('a', {
      nx: { name: 'a', targets: { custom: { command: 'echo' } } },
    });
    applySkipMarker(pkgPath);
    applySkipMarker(pkgPath);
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
    mkdirSync(pkgDir('c'), { recursive: true });
    writeFileSync(
      join(pkgDir('c'), 'package.json'),
      JSON.stringify({ version: '1.0.0' }, null, 2),
    );
    // project.json name wins over the directory name
    writePkg('d');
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
});

describe('cascadeSkips', () => {
  it('propagates skips transitively over reverse dependency edges', () => {
    const dependents = buildInternalDependents([
      {
        project: 'a',
        packageName: 'a',
        root: '',
        pkgPath: '',
        pkg: { name: 'a', dependencies: { b: '1.0.0' } },
      },
      {
        project: 'b',
        packageName: 'b',
        root: '',
        pkgPath: '',
        pkg: { name: 'b', dependencies: { c: '1.0.0', external: '^1' } },
      },
      {
        project: 'c',
        packageName: 'c',
        root: '',
        pkgPath: '',
        pkg: { name: 'c' },
      },
      {
        project: 'd',
        packageName: 'd',
        root: '',
        pkgPath: '',
        pkg: { name: 'd' },
      },
    ]);
    const direct = new Set(['c']);
    const skipped = cascadeSkips(direct, dependents);
    expect([...skipped.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(skipped.get('b')).toEqual(['c']);
    expect(skipped.get('a')).toEqual(['b']);
    expect(skipped.get('c')).toEqual([]);
  });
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
    expect(result.mutated).toEqual([]);
    expect(
      JSON.parse(readFileSync(join(pkgDir('a'), 'package.json'), 'utf-8')),
    ).not.toHaveProperty('private', true);
  });

  it('skips (and marks private) a not-ready leaf but keeps exit 0', async () => {
    writePkg('a');
    writePkg('b');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({
          a: reportLine([
            'not on npm — OIDC trusted publishing cannot create a package',
          ]),
          b: reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.ready.map((p) => p.project)).toEqual(['b']);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toMatchObject({
      project: 'a',
      problems: [
        'not on npm — OIDC trusted publishing cannot create a package',
      ],
      blockedBy: [],
    });
    expect(result.mutated).toHaveLength(1);
    expect(
      JSON.parse(readFileSync(join(pkgDir('a'), 'package.json'), 'utf-8')),
    ).toMatchObject({ private: true });
  });

  it('cascades the skip to internal dependents of a not-ready package', async () => {
    writePkg('dep');
    writePkg('app', {}, { dep: '1.0.0' });
    writePkg('unrelated');
    const result = await runGate(
      base({
        runCheck: async (project) =>
          project.project === 'dep'
            ? reportLine(['not on npm'])
            : reportLine([]),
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
      JSON.parse(readFileSync(join(pkgDir('app'), 'package.json'), 'utf-8')),
    ).toMatchObject({ private: true });
    expect(
      JSON.parse(readFileSync(join(pkgDir('dep'), 'package.json'), 'utf-8')),
    ).toMatchObject({ private: true });
  });

  it('fails with exit 1 when no package is ready', async () => {
    writePkg('a');
    writePkg('b');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({ a: reportLine(['x']), b: reportLine(['y']) }),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.skipped).toHaveLength(2);
  });

  it('fails with exit 1 when every package is not ready', async () => {
    writePkg('a');
    const result = await runGate(
      base({
        runCheck: stubRunCheck({ a: reportLine(['not on npm']) }),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.ready).toEqual([]);
    expect(result.skipped[0]).toMatchObject({ project: 'a', blockedBy: [] });
  });

  it('treats a crashed check as a skip with a problem line', async () => {
    writePkg('a');
    const result = await runGate(
      base({
        runCheck: async (project) =>
          project.project === 'a'
            ? { code: 2, stdout: '', stderr: 'spawn failed' }
            : reportLine([]),
      }),
    );
    expect(result.skipped[0]).toMatchObject({ project: 'a' });
    expect(result.skipped[0]?.problems[0]).toContain('no report');
  });

  it('dry-run reports skips without mutating package.json', async () => {
    writePkg('a');
    writePkg('b');
    const result = await runGate(
      base({
        dryRun: true,
        runCheck: stubRunCheck({
          a: reportLine(['not on npm']),
          b: reportLine([]),
        }),
      }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.mutated).toEqual([]);
    expect(
      JSON.parse(readFileSync(join(pkgDir('a'), 'package.json'), 'utf-8')),
    ).not.toHaveProperty('private');
  });

  it('fails with exit 1 when no publishable packages exist', async () => {
    const result = await runGate(base());
    expect(result.exitCode).toBe(1);
  });
});
