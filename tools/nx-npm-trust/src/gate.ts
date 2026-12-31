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
//   - Internal dependents of such a package are skipped too — through
//     the dependency edges whose absence can break a consumer's install
//     (`dependencies` and non-optional `peerDependencies`; consumers
//     never install a dependency's transitive devDependencies, and npm
//     tolerates unresolvable optionalDependencies and optional peers, so
//     edges through those must not withhold a package): they would
//     otherwise pin a dependency version that never reaches the registry
//     and ship a broken install tree (see the v0.4.18 incident described
//     in publish.yml; abapify/adt-cli#631 prompted this hardening).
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

import {
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  type Dirent,
} from 'node:fs';
import { basename, join } from 'node:path';
import { spawn } from 'node:child_process';

/** Marker line check.ts prints with `--verbose` (structured report). */
const REPORT_PREFIX = '__NPM_CHECK_JSON__ ';

const DEFAULT_REGISTRY = 'https://registry.npmjs.org/';
const DEFAULT_PACKAGES_DIR = 'packages';
/** One check.ts run: npm view + access probes + npm pack --dry-run. The
 * outer cap must exceed check.ts's own budget (4 npm probes à 20s + a
 * 90s pack check + runtime startup) so a healthy check is never killed. */
const DEFAULT_CHECK_TIMEOUT_MS = 240_000;
/** Parallel check runs (network-bound npm probes). */
const CHECK_CONCURRENCY = 8;

interface PkgJson {
  name?: string;
  version?: string;
  private?: boolean;
  nx?: { name?: string; targets?: Record<string, unknown> };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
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
  /** When set, the gate writes the skipped nx project names (one per
   * line) to this file after the run — consumers downstream (e.g. the
   * publish workflow's smoke test) use it to resolve the latest
   * PUBLISHED version for packages this run will not ship. */
  skipListFile?: string;
  /** Check runner override (tests inject a stub here). */
  runCheck?: RunCheckFn;
  /** Line logger (defaults to console.log). */
  log?: (message: string) => void;
}

/**
 * Enumerate publishable packages the same way the nx-npm-trust plugin
 * does: every package.json under `packagesDir` (recursively, node_modules
 * excluded) whose manifest is non-private and has a name. The plugin
 * matches package manifests at any depth, so nested publishable packages
 * must be enumerated too — a direct-children-only walk would let them
 * publish ungated. Throws when a subtree cannot be read or when two
 * packages resolve to the same nx project id — both must fail the gate
 * instead of silently skipping packages (an unchecked package would
 * publish ungated).
 */
export function enumerateProjects(
  workspaceRoot: string,
  packagesDir = DEFAULT_PACKAGES_DIR,
): GateProject[] {
  const rootsDir = join(workspaceRoot, packagesDir);
  // codacy-disable-next-line
  if (!existsSync(rootsDir)) return [];
  const dirs: string[] = [];
  collectManifestDirs(rootsDir, dirs);
  const projects = dirs
    .map((root) => readGateProject(root))
    .filter((p): p is GateProject => p !== null);
  rejectDuplicateProjectIds(projects);
  return projects;
}

/** Recursively collect directories under `dir` holding a package.json.
 * Propagates read failures — a subtree the gate cannot see must fail the
 * release, not silently skip its packages. */
function collectManifestDirs(dir: string, out: string[]): void {
  let entries: Dirent[];
  try {
    // codacy-disable-next-line
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    throw new Error(
      `unreadable package directory ${dir} — cannot gate its packages: ${String(err)}`,
      { cause: err },
    );
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'node_modules') continue;
    const root = join(dir, entry.name);
    // codacy-disable-next-line
    if (existsSync(join(root, 'package.json'))) out.push(root);
    collectManifestDirs(root, out);
  }
}

/** Two publishable packages must never share an nx project id: the check
 * pool, partition and skip markers all key on it, so a collision would
 * hide one package's verdict entirely. Throws with both paths. */
function rejectDuplicateProjectIds(projects: GateProject[]): void {
  const seen = new Map<string, string>();
  for (const project of projects) {
    const previous = seen.get(project.project);
    if (previous) {
      throw new Error(
        `duplicate nx project id '${project.project}' — both ${previous} and ${project.root} are publishable; rename one project or give it a project.json name`,
      );
    }
    seen.set(project.project, project.root);
  }
}

/** Parse one package directory into a gate project, or null to skip it. */
function readGateProject(root: string): GateProject | null {
  const pkgPath = join(root, 'package.json');
  // codacy-disable-next-line
  if (!existsSync(pkgPath)) return null;
  const pkg = readPkgJson(pkgPath);
  if (!pkg) return null;
  // Private packages never publish and the plugin registers no check
  // target for them — keep both sides consistent.
  if (pkg.private || !pkg.name) return null;
  return {
    project: readProjectName(root) ?? basename(root),
    packageName: pkg.name,
    root,
    pkgPath,
    pkg,
  };
}

function readPkgJson(pkgPath: string): PkgJson | null {
  try {
    // codacy-disable-next-line
    return JSON.parse(readFileSync(pkgPath, 'utf-8')) as PkgJson;
  } catch {
    return null; // unparseable manifests are not publishable either
  }
}

/** project.json `name` wins over the directory name (mirrors the plugin). */
function readProjectName(root: string): string | null {
  const projectJsonPath = join(root, 'project.json');
  // codacy-disable-next-line
  if (!existsSync(projectJsonPath)) return null;
  try {
    // codacy-disable-next-line
    const projectJson = JSON.parse(readFileSync(projectJsonPath, 'utf-8')) as {
      name?: string;
    };
    return projectJson.name ?? null;
  } catch {
    return null; // fall back to the directory name
  }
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
    outcome.problems[0].startsWith('not on npm') &&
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
  // codacy-disable-next-line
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
  // codacy-disable-next-line
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
}

/**
 * Internal package names a project REQUIRES for installability — the
 * dependency sections whose edges make a consumer's install fail when
 * the pinned version never reaches the registry:
 *   - `dependencies`: shipped; npm must resolve every pin (an absent
 *     version fails the install with ETARGET).
 *   - `peerDependencies`: shipped too, and npm >= 7 auto-installs
 *     unsatisfied peers, so an exact peer pin on an unpublished version
 *     breaks the install exactly like a dependencies pin — EXCEPT for
 *     peers declared optional via `peerDependenciesMeta` (npm need not
 *     auto-install those and tolerates their absence).
 * Deliberately NOT included:
 *   - `devDependencies`: npm packs them into the published manifest, but
 *     CONSUMERS never install a dependency's transitive devDependencies,
 *     so a skipped devDependency cannot make the dependent's tarball
 *     uninstallable — cascading through it would withhold perfectly
 *     publishable packages (the live shape of @abapify/adt, the bundle,
 *     whose internal deps are ALL devDependencies).
 *   - `optionalDependencies` ship, but npm tolerates resolution failures
 *     for them (warning, not error), so the published artifact still
 *     installs.
 * With the fixed release group pinning exact run versions, a skipped
 * dependency's published state (its last released version, or nothing at
 * all) can never satisfy a required edge's pin — which is why the
 * dependent is skipped instead of shipping a broken install tree (the
 * v0.4.18 class; abapify/adt-cli#631 prompted this hardening).
 * Object.entries/destructuring below (no computed member access on the
 * manifest record) keeps the security linters happy.
 */
function internalDeps(project: GateProject, known: Set<string>): string[] {
  const pkg = project.pkg;
  const optionalPeers = new Set(
    Object.entries(pkg.peerDependenciesMeta ?? {})
      .filter(([, meta]) => meta?.optional === true)
      .map(([name]) => name),
  );
  const candidates = [
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}).filter(
      (dep) => !optionalPeers.has(dep),
    ),
  ];
  return candidates.filter((dep) => known.has(dep));
}

/**
 * Reverse dependency graph across the workspace, keyed by NX PROJECT
 * name — the same key space `cascadeSkips` seeds and looks up. Dependents
 * are matched via the dependency's npm package name (what the manifest
 * actually lists, e.g. `@abapify/adk`) and mapped to that package's
 * project name (`adk`); keying by package name would never match for
 * scoped packages and silently disable the cascade.
 */
export function buildInternalDependents(
  projects: GateProject[],
): Map<string, string[]> {
  const projectOfPackage = new Map(
    projects.map((p) => [p.packageName, p.project]),
  );
  const knownPackages = new Set(projectOfPackage.keys());
  // Per-dependency sets dedupe dependents required through several
  // sections of one manifest (e.g. the same package listed in BOTH
  // dependencies and peerDependencies) — each dependent is emitted
  // exactly once.
  const dependents = new Map<string, Set<string>>();
  for (const project of projects) {
    for (const dep of internalDeps(project, knownPackages)) {
      const depProject = projectOfPackage.get(dep) as string;
      const set = dependents.get(depProject) ?? new Set<string>();
      set.add(project.project);
      dependents.set(depProject, set);
    }
  }
  return new Map([...dependents].map(([dep, set]) => [dep, [...set]]));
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
    if (skipped.has(project)) continue;
    skipped.set(project, []);
    queue.push(project);
  }
  while (queue.length > 0) {
    const dep = queue.pop() ?? '';
    addDependents(dep, dependents.get(dep) ?? [], skipped, queue);
  }
  return skipped;
}

/** Enqueue not-yet-skipped dependents of `dep` (blocked by it). */
function addDependents(
  dep: string,
  names: string[],
  skipped: Map<string, string[]>,
  queue: string[],
): void {
  for (const dependent of names) {
    if (skipped.has(dependent)) continue;
    skipped.set(dependent, [dep]);
    queue.push(dependent);
  }
}

/**
 * check.ts is TypeScript — run it with bun. When gate.ts itself runs
 * under bun, reuse the exact binary; otherwise resolve `bun` from PATH
 * (`node gate.ts` during local debugging must not silently fail the
 * check for every package).
 */
function checkRuntime(): string {
  return basename(process.execPath) === 'bun' ? process.execPath : 'bun';
}

/** Default runner: execute check.ts with the CI gates + verbose report. */
export const defaultRunCheck: RunCheckFn = (project, registry) =>
  new Promise((resolve) => {
    const checkScript = join(import.meta.dirname, 'check.ts');
    const child = spawn(
      checkRuntime(),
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
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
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

/** How a package's check outcome is treated by the gate. */
type Verdict = 'ready' | 'skipped' | 'blocking';

function verdictOf(outcome: CheckOutcome): Verdict {
  if (outcome.ready) return 'ready';
  if (isSoleNotOnNpm(outcome)) return 'skipped';
  return 'blocking';
}

/** Human label for a package verdict (explicit branches — no computed
 * record access, which the security linters flag as injection sinks). */
function verdictLabel(verdict: Verdict): string {
  if (verdict === 'ready') return 'ready to publish';
  if (verdict === 'skipped') return 'not on npm yet (will be skipped)';
  return 'BLOCKING — release fails';
}

/** check.ts human summary lines (everything except the JSON report). */
function checkSummaryLines(
  project: GateProject,
  outcome: CheckOutcome,
  verdict: Verdict,
): string[] {
  const symbol = verdict === 'ready' ? '✓' : '✗';
  const lines = [`${symbol} ${project.packageName} — ${verdictLabel(verdict)}`];
  for (const problem of outcome.problems) {
    lines.push(`  ! ${problem}`);
  }
  return lines;
}

interface Partition {
  ready: GateProject[];
  skippableProblems: Map<string, string[]>;
  blockingProblems: Map<string, string[]>;
}

/**
 * Run check.ts for every publishable package with a bounded-concurrency
 * pool (network-bound npm probes; a sequential loop would blow the
 * publish job's 15-minute budget across 40+ packages).
 */
async function runCheckPool(
  projects: GateProject[],
  runCheck: RunCheckFn,
  registry: string,
): Promise<Map<string, CheckOutcome>> {
  const outcomes = new Map<string, CheckOutcome>();
  // shift() keeps the exactly-once claim without computed indexing
  // (which the security linters flag as an object-injection sink).
  const pending = [...projects];
  const worker = async (): Promise<void> => {
    while (pending.length > 0) {
      const project = pending.shift();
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
  return outcomes;
}

/** Split outcomes into ready / skippable / blocking, logging per package. */
function partitionOutcomes(
  projects: GateProject[],
  outcomes: Map<string, CheckOutcome>,
  log: (message: string) => void,
): Partition {
  const partition: Partition = {
    ready: [],
    skippableProblems: new Map(),
    blockingProblems: new Map(),
  };
  // Emit summaries in project order for deterministic CI logs.
  for (const project of projects) {
    const outcome = outcomes.get(project.project);
    if (!outcome) continue;
    // Re-emit the per-package check summary (minus the machine report
    // line) so CI logs stay as readable as the previous `nx run-many`.
    const verdict = verdictOf(outcome);
    for (const line of checkSummaryLines(project, outcome, verdict)) {
      log(line);
    }
    if (verdict === 'ready') {
      partition.ready.push(project);
    } else if (verdict === 'skipped') {
      partition.skippableProblems.set(project.project, outcome.problems);
    } else {
      partition.blockingProblems.set(project.project, outcome.problems);
    }
  }
  return partition;
}

/** Cascade-skipped dependents must not publish either — drop them. */
function dropCascaded(
  ready: GateProject[],
  cascade: Map<string, string[]>,
): void {
  const stillReady = ready.filter((p) => !cascade.has(p.project));
  ready.length = 0;
  ready.push(...stillReady);
}

function toSkippedProjects(
  cascade: Map<string, string[]>,
  seedProblems: Map<string, string[]>,
  byProject: Map<string, GateProject>,
): SkippedProject[] {
  return [...cascade.entries()].map(([project, blockedBy]) => {
    const info = byProject.get(project) as GateProject;
    return {
      project,
      packageName: info.packageName,
      problems: blockedBy.length === 0 ? (seedProblems.get(project) ?? []) : [],
      blockedBy,
    };
  });
}

function toBlockingProjects(
  blockingProblems: Map<string, string[]>,
  byProject: Map<string, GateProject>,
): BlockingProject[] {
  return [...blockingProblems.entries()].map(([project, problems]) => {
    const info = byProject.get(project) as GateProject;
    return { project, packageName: info.packageName, problems };
  });
}

/** Apply the skip marker to every skipped package; return mutated paths. */
function applySkipMarkers(
  skipped: SkippedProject[],
  byProject: Map<string, GateProject>,
): string[] {
  const mutated: string[] = [];
  for (const skippedProject of skipped) {
    const info = byProject.get(skippedProject.project) as GateProject;
    applySkipMarker(info.pkgPath);
    mutated.push(info.pkgPath);
  }
  return mutated;
}

function operatorHint(skipped: SkippedProject, project: string): string {
  if (skipped.problems.some((p) => p.startsWith('not on npm'))) {
    return `fix: run \`nx run ${project}:prepare-for-publish\` locally (needs npm login + 2FA), then re-tag`;
  }
  return `fix: ${skipped.problems[0] ?? 'unknown problem'}`;
}

interface SummaryState {
  projectCount: number;
  readyCount: number;
  skipped: SkippedProject[];
  blocking: BlockingProject[];
  mutated: string[];
  dryRun: boolean;
  exitCode: number;
}

function logSummary(state: SummaryState, log: (message: string) => void): void {
  log(
    `[publish-gate] ${state.readyCount}/${state.projectCount} package(s) passed the trusted-publishing preflight.`,
  );
  logSkipped(state.skipped, log);
  logBlocking(state.blocking, log);
  logFooter(state, log);
  if (state.readyCount === 0) {
    log(
      '[publish-gate] NO package is ready to publish — failing the gate (systemic registry/build problem?).',
    );
  }
}

function logSkipped(
  skipped: SkippedProject[],
  log: (message: string) => void,
): void {
  if (skipped.length === 0) return;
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

function logBlocking(
  blocking: BlockingProject[],
  log: (message: string) => void,
): void {
  if (blocking.length === 0) return;
  log(
    `[publish-gate] ${blocking.length} package(s) have BLOCKING problems — failing the release:`,
  );
  for (const b of blocking) {
    log(
      `[publish-gate]   - ${b.project} (${b.packageName}): ${b.problems.join('; ')}`,
    );
  }
}

function logFooter(state: SummaryState, log: (message: string) => void): void {
  // Precomputed outside the branch: CodeScene flags multi-operator
  // conditions inside if-statements (complex conditional smell).
  const dryRunNotice =
    state.dryRun && state.exitCode === 0 && state.skipped.length > 0;
  if (dryRunNotice) {
    log('[publish-gate] --dry-run: package.json files were NOT modified.');
    return;
  }
  if (state.mutated.length > 0) {
    log(
      `[publish-gate] mutated ${state.mutated.length} package.json file(s) for this run only (never committed).`,
    );
  }
}

/**
 * Run the publish gate over all publishable packages. Only a confirmed
 * `not on npm` sole problem is non-blocking (skip + cascade); everything
 * else fails the release. Mutates package.json files of skipped packages
 * unless {@link GateOptions.dryRun} is set; a failing gate mutates
 * nothing.
 */
export async function runGate(options: GateOptions): Promise<GateResult> {
  const {
    workspaceRoot,
    packagesDir = DEFAULT_PACKAGES_DIR,
    registry = DEFAULT_REGISTRY,
    dryRun = false,
    skipListFile,
    runCheck = defaultRunCheck,
    log = (message: string) => {
      console.log(message);
    },
  } = options;

  let projects: GateProject[];
  try {
    projects = enumerateProjects(workspaceRoot, packagesDir);
  } catch (err) {
    // Discovery failures (unreadable subtree, duplicate project ids) are
    // blocking: a package the gate cannot see or disambiguate would
    // publish ungated.
    log(`[publish-gate] BLOCKING — package discovery failed: ${String(err)}`);
    return { ready: [], skipped: [], blocking: [], mutated: [], exitCode: 1 };
  }
  if (projects.length === 0) {
    log(`[publish-gate] no publishable packages found under ${packagesDir}/`);
    return { ready: [], skipped: [], blocking: [], mutated: [], exitCode: 1 };
  }

  const outcomes = await runCheckPool(projects, runCheck, registry);
  const partition = partitionOutcomes(projects, outcomes, log);

  const byProject = new Map(projects.map((p) => [p.project, p]));
  const cascade = cascadeSkips(
    partition.skippableProblems.keys(),
    buildInternalDependents(projects),
  );
  dropCascaded(partition.ready, cascade);
  const skipped = toSkippedProjects(
    cascade,
    partition.skippableProblems,
    byProject,
  );
  const blocking = toBlockingProjects(partition.blockingProblems, byProject);

  // Blocking problems and a publish-nothing run both fail the release.
  const exitCode = blocking.length > 0 || partition.ready.length === 0 ? 1 : 0;
  const mutated =
    exitCode === 0 && !dryRun ? applySkipMarkers(skipped, byProject) : [];
  // Downstream consumers (the publish workflow's smoke test) need to know
  // which packages this run will NOT ship, so they resolve the latest
  // published version for them instead of an unpublished disk version.
  if (skipListFile) {
    writeFileSync(
      skipListFile,
      skipped.map((s) => s.project).join('\n') + '\n',
      'utf-8',
    );
  }

  logSummary(
    {
      projectCount: projects.length,
      readyCount: partition.ready.length,
      skipped,
      blocking,
      mutated,
      dryRun,
      exitCode,
    },
    log,
  );

  return {
    ready: partition.ready,
    skipped,
    blocking,
    mutated,
    exitCode,
  };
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
    skipListFile: hasFlag('skip-list-file')
      ? getFlag('skip-list-file', '')
      : undefined,
  });
  return result.exitCode;
}

if (import.meta.main) {
  process.exit(await main());
}
