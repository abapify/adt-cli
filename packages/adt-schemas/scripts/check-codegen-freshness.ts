#!/usr/bin/env npx tsx
/**
 * Verify adt-schemas generated output freshness and byte-idempotency.
 *
 * The check stages the current XSD input tree in the repository-local ignored
 * tmp/ directory, runs the canonical ts-xsd + Prettier pipeline twice, and
 * compares complete output trees byte-for-byte. It intentionally does not
 * download SAP input: `.xsd/sap` must already be present from the pinned
 * `adt-schemas:download` target so the input boundary is explicit.
 */

import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDir, '..');
const repoRoot = resolve(projectRoot, '../..');
const generatedDir = join(projectRoot, 'src/schemas/generated');
const sapXsdDir = join(projectRoot, '.xsd/sap');
const customXsdDir = join(projectRoot, '.xsd/custom');
const checkBaseDir = join(repoRoot, 'tmp');

const npxCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx';

interface FreshnessWorkspace {
  checkRoot: string;
  stageRoot: string;
  firstRunSnapshot: string;
  stageGeneratedDir: string;
}

function createWorkspace(): FreshnessWorkspace {
  mkdirSync(checkBaseDir, { recursive: true });
  const checkRoot = mkdtempSync(
    join(checkBaseDir, 'adt-schemas-codegen-freshness-'),
  );
  const stageRoot = join(checkRoot, 'stage');
  return {
    checkRoot,
    stageRoot,
    firstRunSnapshot: join(checkRoot, 'first-run'),
    stageGeneratedDir: join(stageRoot, 'src/schemas/generated'),
  };
}

interface CommandSpec {
  command: string;
  args: string[];
  cwd: string;
}

interface TreeSnapshot {
  root: string;
  files: string[];
  fileSet: Set<string>;
}

interface TreeRoots {
  expectedRoot: string;
  actualRoot: string;
}

interface TreeComparison {
  expected: TreeSnapshot;
  actual: TreeSnapshot;
}

interface MissingFileComparison {
  source: TreeSnapshot;
  other: TreeSnapshot;
  label: string;
}

interface DifferenceReport {
  title: string;
  differences: string[];
}

function run(spec: CommandSpec): void {
  try {
    execFileSync(spec.command, spec.args, {
      cwd: spec.cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (error) {
    const failure = error as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
    };
    const stdout = failure.stdout?.toString() ?? '';
    const stderr = failure.stderr?.toString() ?? '';
    throw new Error(
      `Command failed in ${spec.cwd}: ${spec.command} ${spec.args.join(' ')}\n${stdout}${stderr}`,
      { cause: error },
    );
  }
}

function listFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const result: string[] = [];

  const visit = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name, 'en'),
    );
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.isFile()) {
        result.push(relative(root, path).replaceAll('\\', '/'));
      }
    }
  };

  visit(root);
  return result;
}

function snapshotTree(root: string): TreeSnapshot {
  const files = listFiles(root);
  return { root, files, fileSet: new Set(files) };
}

function missingFileDifferences(comparison: MissingFileComparison): string[] {
  const differences: string[] = [];
  for (const file of comparison.source.files) {
    if (!comparison.other.fileSet.has(file)) {
      differences.push(`${comparison.label}: ${file}`);
    }
  }
  return differences;
}

function contentDifferences(comparison: TreeComparison): string[] {
  const differences: string[] = [];
  const sharedFiles = comparison.expected.files.filter((file) =>
    comparison.actual.fileSet.has(file),
  );
  for (const file of sharedFiles) {
    const expected = readFileSync(join(comparison.expected.root, file));
    const actual = readFileSync(join(comparison.actual.root, file));
    if (!expected.equals(actual)) {
      differences.push(`content differs: ${file}`);
    }
  }
  return differences;
}

function compareTrees(roots: TreeRoots): string[] {
  const comparison: TreeComparison = {
    expected: snapshotTree(roots.expectedRoot),
    actual: snapshotTree(roots.actualRoot),
  };

  return [
    ...missingFileDifferences({
      source: comparison.expected,
      other: comparison.actual,
      label: 'missing in actual',
    }),
    ...missingFileDifferences({
      source: comparison.actual,
      other: comparison.expected,
      label: 'unexpected in actual',
    }),
    ...contentDifferences(comparison),
  ].sort((a, b) => a.localeCompare(b, 'en'));
}

function printDifferences(report: DifferenceReport): void {
  console.error(`\n❌ ${report.title}`);
  for (const difference of report.differences.slice(0, 30)) {
    console.error(`  - ${difference}`);
  }
  if (report.differences.length > 30) {
    console.error(`  … ${report.differences.length - 30} more differences`);
  }
}

function linkTsXsdForStage(stageRoot: string): void {
  const scopeDir = join(stageRoot, 'node_modules/@abapify');
  mkdirSync(scopeDir, { recursive: true });
  symlinkSync(
    join(repoRoot, 'packages/ts-xsd'),
    join(scopeDir, 'ts-xsd'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
}

function runCanonicalGeneration(workspace: FreshnessWorkspace): void {
  run({
    command: process.execPath,
    args: [join(repoRoot, 'packages/ts-xsd/dist/codegen/cli.mjs'), 'codegen'],
    cwd: workspace.stageRoot,
  });
  run({
    command: npxCommand,
    args: [
      'prettier',
      '--write',
      'src/schemas/generated/**/*.{ts,js,json}',
      '--ignore-unknown',
    ],
    cwd: workspace.stageRoot,
  });
}

function main(): void {
  if (!existsSync(sapXsdDir)) {
    throw new Error(
      'SAP XSD input is missing at packages/adt-schemas/.xsd/sap. ' +
        'Run `bunx nx run adt-schemas:download` first; this check intentionally ' +
        'does not hide the external input boundary by downloading implicitly.',
    );
  }
  if (!existsSync(customXsdDir)) {
    throw new Error('Custom XSD input is missing at .xsd/custom');
  }
  if (!existsSync(generatedDir)) {
    throw new Error('Generated output is missing at src/schemas/generated');
  }

  const workspace = createWorkspace();
  mkdirSync(workspace.stageRoot, { recursive: true });
  cpSync(join(projectRoot, '.xsd'), join(workspace.stageRoot, '.xsd'), {
    recursive: true,
  });
  cpSync(
    join(projectRoot, 'ts-xsd.config.ts'),
    join(workspace.stageRoot, 'ts-xsd.config.ts'),
  );
  linkTsXsdForStage(workspace.stageRoot);

  runCanonicalGeneration(workspace);
  cpSync(workspace.stageGeneratedDir, workspace.firstRunSnapshot, {
    recursive: true,
  });

  runCanonicalGeneration(workspace);
  const idempotencyDifferences = compareTrees({
    expectedRoot: workspace.firstRunSnapshot,
    actualRoot: workspace.stageGeneratedDir,
  });
  if (idempotencyDifferences.length > 0) {
    printDifferences({
      title: 'Repeated canonical codegen is not byte-idempotent',
      differences: idempotencyDifferences,
    });
    process.exit(1);
  }

  const freshnessDifferences = compareTrees({
    expectedRoot: workspace.stageGeneratedDir,
    actualRoot: generatedDir,
  });
  if (freshnessDifferences.length > 0) {
    printDifferences({
      title: 'Checked-in generated output does not match canonical output',
      differences: freshnessDifferences,
    });
    console.error(
      '\nRegenerate with `bunx nx run adt-schemas:codegen` after ensuring ' +
        'the pinned SAP XSD input is present.',
    );
    process.exit(1);
  }

  rmSync(workspace.checkRoot, { recursive: true, force: true });
  console.log(
    `✅ adt-schemas generated output is fresh and byte-idempotent (${listFiles(generatedDir).length} files)`,
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
