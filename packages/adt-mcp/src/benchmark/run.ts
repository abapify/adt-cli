/**
 * CLI entry for the deterministic MCP ergonomics benchmark.
 *
 * Usage from packages/adt-mcp:
 *   bun src/benchmark/run.ts --update
 *   bun src/benchmark/run.ts --check
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  facadeActionCoverageFailures,
  facadeSchemaBudgetViolations,
  generateBenchmarkArtifact,
  renderJsonArtifact,
  renderMarkdownReport,
} from './runner';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const outputDirectory = resolve(packageRoot, 'benchmark/generated');
const jsonPath = resolve(outputDirectory, 'mcp-ergonomics-benchmark.json');
const markdownPath = resolve(outputDirectory, 'mcp-ergonomics-benchmark.md');

export interface BenchmarkOutputPaths {
  jsonPath: string;
  markdownPath: string;
}

export function benchmarkOutputPaths(): BenchmarkOutputPaths {
  return { jsonPath, markdownPath };
}

async function writeArtifacts(): Promise<void> {
  const artifact = await generateBenchmarkArtifact();
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(jsonPath, renderJsonArtifact(artifact), 'utf8');
  await writeFile(markdownPath, renderMarkdownReport(artifact), 'utf8');
  process.stdout.write(
    `MCP ergonomics benchmark artifacts updated:\n- ${jsonPath}\n- ${markdownPath}\n`,
  );
}

async function readExisting(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

interface BenchmarkValidationFailures {
  freshness: readonly string[];
  schemaBudget: readonly string[];
  actionCoverage: readonly string[];
}

interface RenderedBenchmarkArtifacts {
  json: string;
  markdown: string;
}

interface ArtifactFreshnessComparison {
  path: string;
  actual: string | undefined;
  expected: string;
}

interface FailureSectionInput {
  label: string;
  failures: readonly string[];
}

function artifactFreshnessFailure(
  comparison: ArtifactFreshnessComparison,
): readonly string[] {
  if (comparison.actual === comparison.expected) return [];
  const status = comparison.actual === undefined ? 'missing' : 'stale';
  return [`${status} ${comparison.path}`];
}

async function readFreshnessFailures(
  rendered: RenderedBenchmarkArtifacts,
): Promise<readonly string[]> {
  const [actualJson, actualMarkdown] = await Promise.all([
    readExisting(jsonPath),
    readExisting(markdownPath),
  ]);
  const comparisons: readonly ArtifactFreshnessComparison[] = [
    { path: jsonPath, actual: actualJson, expected: rendered.json },
    { path: markdownPath, actual: actualMarkdown, expected: rendered.markdown },
  ];
  return comparisons.flatMap(artifactFreshnessFailure);
}

async function collectValidationFailures(): Promise<BenchmarkValidationFailures> {
  const artifact = await generateBenchmarkArtifact();
  const freshness = await readFreshnessFailures({
    json: renderJsonArtifact(artifact),
    markdown: renderMarkdownReport(artifact),
  });
  return {
    freshness,
    schemaBudget: facadeSchemaBudgetViolations(
      artifact.productionFacade.surface,
    ),
    actionCoverage: facadeActionCoverageFailures(artifact.facadeActionCoverage),
  };
}

function hasValidationFailures(failures: BenchmarkValidationFailures): boolean {
  return Object.values(failures).some((group) => group.length > 0);
}

function failureSection(section: FailureSectionInput): readonly string[] {
  if (section.failures.length === 0) return [];
  const items = section.failures.map((failure) => `- ${failure}`).join('\n');
  return [`${section.label}:\n${items}`];
}

function validationSections(
  failures: BenchmarkValidationFailures,
): readonly string[] {
  const sections: readonly FailureSectionInput[] = [
    { label: 'artifact freshness failures', failures: failures.freshness },
    { label: 'schema budget violations', failures: failures.schemaBudget },
    {
      label: 'facade action coverage failures',
      failures: failures.actionCoverage,
    },
  ];
  return sections.flatMap(failureSection);
}

function freshnessRemediation(failures: BenchmarkValidationFailures): string {
  const onlyFreshness =
    failures.schemaBudget.length === 0 && failures.actionCoverage.length === 0;
  if (onlyFreshness) {
    return 'Run: bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache';
  }
  return 'Regenerate artifacts with bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache, then reduce the production facade schema cost, close the action coverage gap, or deliberately ratchet the documented budgets/coverage model in a reviewed change.';
}

function validationRemediation(failures: BenchmarkValidationFailures): string {
  if (failures.freshness.length > 0) return freshnessRemediation(failures);
  if (failures.actionCoverage.length > 0) {
    return 'Close the production/projection facade action coverage gap or deliberately revise the optimized projection and documented intentional exclusions in a reviewed change.';
  }
  return 'Reduce the production facade schema cost or deliberately ratchet the documented budgets in a reviewed change.';
}

async function checkArtifacts(): Promise<boolean> {
  const failures = await collectValidationFailures();
  if (!hasValidationFailures(failures)) {
    process.stdout.write('MCP ergonomics benchmark artifacts are fresh.\n');
    return true;
  }

  process.stderr.write(
    `MCP ergonomics benchmark validation failed:\n${validationSections(failures).join('\n')}\n${validationRemediation(failures)}\n`,
  );
  return false;
}

export async function runBenchmarkCli(
  argv: readonly string[],
): Promise<number> {
  const mode = argv.includes('--check')
    ? 'check'
    : argv.includes('--update')
      ? 'update'
      : undefined;

  if (!mode) {
    process.stderr.write('Usage: bun src/benchmark/run.ts --update|--check\n');
    return 2;
  }

  if (mode === 'update') {
    await writeArtifacts();
    return 0;
  }

  return (await checkArtifacts()) ? 0 : 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  runBenchmarkCli(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      process.stderr.write(
        `MCP ergonomics benchmark failed: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      process.exitCode = 1;
    });
}
