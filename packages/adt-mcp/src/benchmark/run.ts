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

async function checkArtifacts(): Promise<boolean> {
  const artifact = await generateBenchmarkArtifact();
  const expectedJson = renderJsonArtifact(artifact);
  const expectedMarkdown = renderMarkdownReport(artifact);
  const [actualJson, actualMarkdown] = await Promise.all([
    readExisting(jsonPath),
    readExisting(markdownPath),
  ]);

  const failures: string[] = [];
  if (actualJson !== expectedJson) {
    failures.push(
      actualJson === undefined ? `missing ${jsonPath}` : `stale ${jsonPath}`,
    );
  }
  if (actualMarkdown !== expectedMarkdown) {
    failures.push(
      actualMarkdown === undefined
        ? `missing ${markdownPath}`
        : `stale ${markdownPath}`,
    );
  }

  if (failures.length > 0) {
    process.stderr.write(
      `MCP ergonomics benchmark artifacts are not fresh:\n${failures.map((failure) => `- ${failure}`).join('\n')}\nRun: bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache\n`,
    );
    return false;
  }

  process.stdout.write('MCP ergonomics benchmark artifacts are fresh.\n');
  return true;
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
