import { existsSync, rmSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { execOutput, ensureDir, findFiles, pathArg } from '../lib/utils';

interface ExtractOptions {
  output: string;
  patterns?: string[];
  verbose?: boolean;
  /** Exact JARs selected by the caller; input directory scanning is only a fallback. */
  jarFiles?: string[];
}

function isJarFile(input: string): boolean {
  if (!input.endsWith('.jar')) return false;
  if (!existsSync(input)) return false;
  return statSync(input).isFile();
}

function resolveJarFiles(input: string, explicitJarFiles?: string[]): string[] {
  if (explicitJarFiles) {
    return [...explicitJarFiles].sort((a, b) => a.localeCompare(b, 'en'));
  }
  if (isJarFile(input)) {
    return [input];
  }
  return findFiles(input, '*.jar');
}

function assertValidJar(jar: string): void {
  try {
    execOutput('unzip', ['-t', '-qq', pathArg(jar)]);
  } catch (error) {
    throw new Error(`Invalid or incomplete JAR artifact: ${jar}`, {
      cause: error,
    });
  }
}

/**
 * Extract files from JAR archives - just unzip preserving package structure
 */
export function extractJars(
  input: string,
  options: ExtractOptions,
): Promise<void> {
  const { output, patterns, verbose = false } = options;

  console.log(`🔧 JAR Extraction`);
  console.log(`   Input: ${input}`);
  console.log(`   Output: ${output}`);
  console.log(`   Patterns: ${patterns ? patterns.join(', ') : 'all files'}`);
  console.log('');

  // An explicit artifact list is authoritative: cache directories are additive,
  // while extraction must reflect the metadata selected by the current download
  // rather than stale sibling JARs.
  const jars = resolveJarFiles(input, options.jarFiles);
  if (jars.length === 0) {
    console.log('❌ No JAR files found');
    return Promise.resolve();
  }

  console.log(`📦 Found ${jars.length} JAR files`);
  console.log('');

  // Clean and create output directory
  if (existsSync(output)) {
    rmSync(output, { recursive: true });
  }
  ensureDir(output);

  // Files to extract - no patterns = extract everything
  const fileArgs = patterns ?? [];

  for (const jar of jars) {
    const jarName = basename(jar);

    if (verbose) {
      console.log(`   📦 ${jarName}`);
    }

    assertValidJar(jar);

    try {
      // Just unzip, preserving directory structure
      execOutput('unzip', [
        '-o',
        '-q',
        pathArg(jar),
        ...fileArgs,
        '-d',
        pathArg(output),
      ]);
    } catch {
      // unzip returns non-zero if no matches, that's ok
    }
  }

  console.log('');
  console.log('✅ Extraction complete!');
  console.log(`   Output: ${output}`);
  return Promise.resolve();
}
