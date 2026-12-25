#!/usr/bin/env bun
// tools/nx-npm-trust/src/gate.ts
//
// CI publish gate for the `Publish` workflow. Runs the per-package
// trusted-publishing preflight (check.ts with `--require-existing
// --pack-check`) for every publishable package, then — and this is the
// difference to a plain `nx run-many -t npm-trust-check` — makes exactly
// one failure mode NON-blocking for the release:
//
//   - Packages that pass every check are left untouched and get published.
//   - A package whose SOLE problem is `not on npm` (confirmed absent via
//     the registry probe) is marked `"private": true` with an explicit
//     `nx-release-publish` target. `@nx/js:release-publish` skips private
//     packages with a warning (and exits successfully), so `nx release
//     publish` stays green while everything that CAN publish DOES publish.
//   - Internal dependents of such a package are skipped too: they would
//     otherwise pin a dependency version that never reaches the registry
//     and ship a broken install tree (see the v0.4.18 incident described
//     in publish.yml).
//   - EVERY other problem — empty tarball, manifest hygiene, registry
//     timeout, crashed check, or `not on npm` combined with anything
//     else — BLOCKS the release (exit 1). With 40+ packages, "at least
//     one ready" must never greenlight a broken existing package.
//
// Exit codes:
//   0 — at least one package is ready and nothing is blocking (skips are
//       reported).
//   1 — any package has a blocking problem, or no package is ready
//       (systemic registry/build failure; abort the release).
//
// The skip marker is a mutation of the package.json in the job's working
// tree. It is intentionally ephemeral: CI runners discard the workspace,
// and a package becomes publishable automatically once an operator runs
// `nx run <pkg>:prepare-for-publish` (npm login + 2FA) for it. Markers are
// only applied when the gate passes; a failing gate mutates nothing. Pass
// `--dry-run` to report without mutating (useful locally).

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawn } from 'node:child_process';

/** Marker line check.ts prints with `--verbose` (structured report). */
const REPORT_PREFIX = '__NPM_CHECK_JSON__ ';

const DEFAULT_REGISTRY = 'https://registry.npmjs.org/';
const DEFAULT_PACKAGES_DIR = 'packages';
/** One check.ts run: npm view + access probes + npm pack --dry-run. */
const DEFAULT_CHECK_TIMEOUT_MS = 120_000;
/** Parallel check runs (network-bound npm probes). */
const CHECK_CONCURRENCY = 8;

const DEP_SECTIONS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

interface PkgJson {
  name?: string;
  version?: string;
  private?: boolean;
  nx?: { name?: string; targets?: Record<string, unknown> };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

/** Subset of check.ts's structured report the gate needs. */
export interface CheckReport {
  name?: string;
  version?: string;
  checks?: { exists?: boolean | string };
  problems?: string[];
}

export interface GateProject {
  /** Nx project name (project.json `name`, falling back to the dir name). */
  project: string;
  /** npm package name. */
  packageName: string;
  /** Absolute path of the package root. */
  root: string;
  /** Absolute path of the package.json. */
  pkgPath: string;
  pkg: PkgJson;
}

export interface SkippedProject {
  project: string;
  packageName: string;
  /** Problems reported by the per-package check (empty for cascades). */
  problems: string[];
  /** Project names this package was skipped for (cascade skips only). */
  blockedBy: string[];
}

/** A package whose problems BLOCK the release (never skippable). */
export interface BlockingProject {
  project: string;
  packageName: string;
  problems: string[];
}

export interface GateResult {
  ready: GateProject[];
  /** Sole `not on npm` packages (plus their internal dependents) — the
   * only non-blocking skips. */
  skipped: SkippedProject[];
  /** Packages with any other problem — they fail the release. */
  blocking: BlockingProject[];
  /** package.json files mutated with the skip marker (empty in dry-run
   * and whenever the gate fails). */
  mutated: string[];
  exitCode: number;
}

export interface RunCheckResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type RunCheckFn = (
  project: GateProject,
  registry: string,
) => Promise<RunCheckResult>;

export interface GateOptions {
  /** Workspace root containing {@link packagesDir}. */
  workspaceRoot: string;
  /** Directory prefix holding publishable packages. @default "packages" */
  packagesDir?: string;
  /** npm registry the per-package checks probe. */
  registry?: string;
  /** Report skips without mutating package.json files. @default false */
  dryRun?: boolean;
  /** Check runner override (tests inject a stub here). */
  runCheck?: RunCheckFn;
  /** Line logger (defaults to console.log). */
  log?: (message: string) => void;
}

/**
 * Enumerate publishable packages the same way the nx-npm-trust plugin
 * does: every directory under `packagesDir` with a non-private
 * package.json that has a name.
 */
export function enumerateProjects(
  workspaceRoot: string,
  packagesDir = DEFAULT_PACKAGES_DIR,
): GateProject[] {
  const rootsDir = join(workspaceRoot, packagesDir);
  if (!existsSync(rootsDir)) return [];
  const projects: GateProject[] = [];
  for (const entry of readdirSync(rootsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const root = join(rootsDir, entry.name);
    const pkgPath = join(root, 'package.json');
    if (!existsSync(pkgPath)) continue;
    let pkg: PkgJson;
    try {
      pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as PkgJson;
    } catch {
      continue; // unparseable manifests are not publishable either
    }
    // Private packages never publish and the plugin registers no check
    // target for them — keep both sides consistent.
    if (pkg.private || !pkg.name) continue;
    let project = basename(root);
    const projectJsonPath = join(root, 'project.json');
    if (existsSync(projectJsonPath)) {
      try {
        const projectJson = JSON.parse(
          readFileSync(projectJsonPath, 'utf-8'),
        ) as { name?: string };
        if (projectJson.name) project = projectJson.name;
      } catch {
        /* fall back to the directory name */
      }
    }
    projects.push({ project, packageName: pkg.name, root, pkgPath, pkg });
  }
  return projects;
}

/**
 * Extract the structured report from check.ts stdout (printed with
 * `--verbose`). Returns null when the run produced no parsable report.
 */
export function parseCheckReport(stdout: string): CheckReport | null {
  const line = stdout.split('\n').find((l) => l.startsWith(REPORT_PREFIX));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(REPORT_PREFIX.length)) as CheckReport;
  } catch {
    return null;
  }
}

/** The check ran: ready flag, blocking problems, and the registry
 * existence flag from the report. */
export interface CheckOutcome {
  ready: boolean;
  problems: string[];
  /** `checks.exists`: true/false, or 'unknown' when the registry probe
   * itself failed. */
  exists?: boolean | string;
}

export function classifyCheck(result: RunCheckResult): CheckOutcome {
  const report = parseCheckReport(result.stdout);
  if (report && Array.isArray(report.problems)) {
    return {
      ready: report.problems.length === 0,
      problems: report.problems,
      exists: report.checks?.exists,
    };
  }
  return {
    ready: false,
    problems: [
      `npm-trust-check produced no report (exit ${result.code})${
        result.stderr.trim() ? `: ${result.stderr.trim().split('\n')[0]}` : ''
      }`,
    ],
  };
}

/**
 * The ONLY non-blocking problem: the package is confirmed absent from npm
 * (`checks.exists === false`) and that is the package's sole problem. Any
 * other problem — pack-check failure, manifest hygiene, registry timeout,
 * crashed check, or not-on-npm combined with anything else — must fail
 * the release: with 40+ packages, "at least one ready" must never
 * greenlight a broken existing package.
 */
export function isSoleNotOnNpm(outcome: CheckOutcome): boolean {
  return (
    outcome.problems.length === 1 &&
    /^not on npm/.test(outcome.problems[0]) &&
    outcome.exists === false
  );
}

/**
 * Mark a package as skipped for this publish run: `"private": true` makes
 * `@nx/js:release-publish` skip it with a warning and exit successfully,
 * and the explicit target keeps `nx release publish` from throwing on the
 * (otherwise missing) `nx-release-publish` target in a fixed release
 * group. Formatting matches the rest of the monorepo (2-space indent,
 * trailing newline — Prettier-normalised).
 */
export function applySkipMarker(pkgPath: string): void {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as PkgJson;
  pkg.private = true;
  pkg.nx = {
    ...pkg.nx,
    targets: {
      ...pkg.nx?.targets,
      'nx-release-publish': {
        executor: '@nx/js:release-publish',
        dependsOn: ['build'],
      },
    },
  };
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
}

/**
 * Reverse dependency graph across the workspace: maps each internal
 * package name to the projects that depend on it (any dependency section).
 */
export function buildInternalDependents(
  projects: GateProject[],
): Map<string, string[]> {
  const byPackage = new Map(projects.map((p) => [p.packageName, p]));
  const dependents = new Map<string, string[]>();
  for (const p of projects) {
    for (const section of DEP_SECTIONS) {
      for (const dep of Object.keys(p.pkg[section] ?? {})) {
        if (byPackage.has(dep)) {
          dependents.set(dep, [...(dependents.get(dep) ?? []), p.project]);
        }
      }
    }
  }
  return dependents;
}

/**
 * Cascade skips: anything that (transitively) depends on a not-ready
 * package must not publish either — its pinned dependency version would
 * never reach the registry and the install tree would be broken. Returns
 * project → immediate blocking project names (empty for direct seeds).
 */
export function cascadeSkips(
  directProjects: Iterable<string>,
  dependents: Map<string, string[]>,
): Map<string, string[]> {
  const skipped = new Map<string, string[]>();
  const queue: string[] = [];
  for (const project of directProjects) {
    if (!skipped.has(project)) {
      skipped.set(project, []);
      queue.push(project);
    }
  }
  while (queue.length > 0) {
    const dep = queue.pop() as string;
    for (const dependent of dependents.get(dep) ?? []) {
      if (skipped.has(dependent)) continue;
      skipped.set(dependent, [dep]);
      queue.push(dependent);
    }
  }
  return skipped;
}

/** Default runner: execute check.ts with the CI gates + verbose report. */
export const defaultRunCheck: RunCheckFn = (project, registry) =>
  new Promise((resolve) => {
    const checkScript = join(import.meta.dirname, 'check.ts');
    const child = spawn(
      process.execPath,
      [
        checkScript,
        '--require-existing',
        '--pack-check',
        '--verbose',
        `--registry=${registry}`,
      ],
      { cwd: project.root },
    );
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(
      () => child.kill('SIGTERM'),
      DEFAULT_CHECK_TIMEOUT_MS,
    );
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk;
    });
    child.on('error', (err: Error) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(err) });
    });
    child.on('close', (code: number | null) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });

function operatorHint(skipped: SkippedProject, project: string): string {
  if (skipped.problems.some((p) => p.includes('not on npm'))) {
    return `fix: run \`nx run ${project}:prepare-for-publish\` locally (needs npm login + 2FA), then re-tag`;
  }
  return `fix: ${skipped.problems[0] ?? 'unknown problem'}`;
}

/**
 * Run the publish gate over all publishable packages. Checks run with a
 * small concurrency pool (network-bound npm probes); a sequential loop
 * would blow the publish job's 15-minute budget across 40+ packages.
 *
 * Blocking semantics: only a confirmed-absent-from-npm package whose sole
 * problem is `not on npm` is skipped (non-blocking) — together with its
 * internal dependents. Any other problem fails the whole release
 * (exit 1). Mutates package.json files of skipped packages unless
 * {@link GateOptions.dryRun} is set; no mutations happen when the gate
 * fails.
 */
export async function runGate(options: GateOptions): Promise<GateResult> {
  const {
    workspaceRoot,
    packagesDir = DEFAULT_PACKAGES_DIR,
    registry = DEFAULT_REGISTRY,
    dryRun = false,
    runCheck = defaultRunCheck,
    log = (message: string) => console.log(message),
  } = options;

  const projects = enumerateProjects(workspaceRoot, packagesDir);
  if (projects.length === 0) {
    log(`[publish-gate] no publishable packages found under ${packagesDir}/`);
    return {
      ready: [],
      skipped: [],
      blocking: [],
      mutated: [],
      exitCode: 1,
    };
  }

  // Bounded-concurrency check pool.
  const outcomes = new Map<string, CheckOutcome>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < projects.length) {
      const project = projects[next];
      next += 1;
      if (!project) continue;
      outcomes.set(
        project.project,
        classifyCheck(await runCheck(project, registry)),
      );
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(CHECK_CONCURRENCY, projects.length) }, () =>
      worker(),
    ),
  );

  const ready: GateProject[] = [];
  const skippableProblems = new Map<string, string[]>();
  const blockingProblems = new Map<string, string[]>();
  // Emit summaries in project order for deterministic CI logs.
  for (const project of projects) {
    const outcome = outcomes.get(project.project);
    if (!outcome) continue;
    // Re-emit the per-package check summary (minus the machine report
    // line) so CI logs stay as readable as the previous `nx run-many`.
    const verdict = outcome.ready
      ? 'ready'
      : isSoleNotOnNpm(outcome)
        ? 'skipped'
        : 'blocking';
    for (const line of checkSummaryLines(project, outcome, verdict)) {
      log(line);
    }
    if (outcome.ready) {
      ready.push(project);
    } else if (isSoleNotOnNpm(outcome)) {
      skippableProblems.set(project.project, outcome.problems);
    } else {
      blockingProblems.set(project.project, outcome.problems);
    }
  }

  const projectsByName = new Map(projects.map((p) => [p.project, p]));
  // Cascade from the skippable seeds only — a blocking package fails the
  // release anyway, and dependents of an absent-from-npm package must not
  // publish (they would pin a version that never reaches the registry).
  const cascade = cascadeSkips(
    skippableProblems.keys(),
    buildInternalDependents(projects),
  );
  // Cascade-skipped dependents must not publish either — drop them from
  // the ready set.
  const stillReady = ready.filter((p) => !cascade.has(p.project));
  ready.length = 0;
  ready.push(...stillReady);
  const skipped: SkippedProject[] = [...cascade.entries()].map(
    ([project, blockedBy]) => {
      const info = projectsByName.get(project) as GateProject;
      return {
        project,
        packageName: info.packageName,
        problems:
          blockedBy.length === 0 ? (skippableProblems.get(project) ?? []) : [],
        blockedBy,
      };
    },
  );
  const blocking: BlockingProject[] = [...blockingProblems.entries()].map(
    ([project, problems]) => {
      const info = projectsByName.get(project) as GateProject;
      return { project, packageName: info.packageName, problems };
    },
  );

  // Blocking problems and a publish-nothing run both fail the release.
  const exitCode = blocking.length > 0 || ready.length === 0 ? 1 : 0;

  const mutated: string[] = [];
  if (exitCode === 0 && !dryRun) {
    for (const skippedProject of skipped) {
      const info = projectsByName.get(skippedProject.project) as GateProject;
      applySkipMarker(info.pkgPath);
      mutated.push(info.pkgPath);
    }
  }

  // Summary
  log(
    `[publish-gate] ${ready.length}/${projects.length} package(s) passed the trusted-publishing preflight.`,
  );
  if (skipped.length > 0) {
    log(
      `[publish-gate] ${skipped.length} package(s) skipped (marked \`"private": true\` + explicit nx-release-publish target; \`nx release publish\` will skip them with a warning):`,
    );
    for (const s of skipped) {
      if (s.blockedBy.length > 0) {
        log(
          `[publish-gate]   - ${s.project} (${s.packageName}): internal dependency ${s.blockedBy.join(', ')} is not on npm yet — skipped so no package ships with an unpublished dep pin`,
        );
      } else {
        log(
          `[publish-gate]   - ${s.project} (${s.packageName}): ${s.problems.join('; ')}`,
        );
        log(`[publish-gate]     ${operatorHint(s, s.project)}`);
      }
    }
  }
  if (blocking.length > 0) {
    log(
      `[publish-gate] ${blocking.length} package(s) have BLOCKING problems — failing the release:`,
    );
    for (const b of blocking) {
      log(
        `[publish-gate]   - ${b.project} (${b.packageName}): ${b.problems.join('; ')}`,
      );
    }
  }
  if (dryRun && skipped.length > 0 && exitCode === 0) {
    log('[publish-gate] --dry-run: package.json files were NOT modified.');
  } else if (mutated.length > 0) {
    log(
      `[publish-gate] mutated ${mutated.length} package.json file(s) for this run only (never committed).`,
    );
  }
  if (ready.length === 0) {
    log(
      '[publish-gate] NO package is ready to publish — failing the gate (systemic registry/build problem?).',
    );
  }

  return {
    ready,
    skipped,
    blocking,
    mutated,
    exitCode,
  };
}

/** check.ts human summary lines (everything except the JSON report). */
function checkSummaryLines(
  project: GateProject,
  outcome: CheckOutcome,
  verdict: 'ready' | 'skipped' | 'blocking',
): string[] {
  const symbol = verdict === 'ready' ? '✓' : '✗';
  const label =
    verdict === 'ready'
      ? 'ready to publish'
      : verdict === 'skipped'
        ? 'not on npm yet (will be skipped)'
        : 'BLOCKING — release fails';
  const lines = [`${symbol} ${project.packageName} — ${label}`];
  for (const problem of outcome.problems) {
    lines.push(`  ! ${problem}`);
  }
  return lines;
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const getFlag = (name: string, fallback: string): string => {
    const hit = args.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : fallback;
  };
  const hasFlag = (name: string): boolean => args.includes(`--${name}`);

  // gate.ts lives at <root>/tools/nx-npm-trust/src/gate.ts
  const workspaceRoot = join(import.meta.dirname, '..', '..', '..');
  const result = await runGate({
    workspaceRoot,
    packagesDir: getFlag('packages-dir', DEFAULT_PACKAGES_DIR),
    registry: getFlag('registry', DEFAULT_REGISTRY),
    dryRun: hasFlag('dry-run'),
  });
  return result.exitCode;
}

if (import.meta.main) {
  main().then((code) => process.exit(code));
}
