import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execOutput, ensureDir, pathArg, urlArg } from '../lib/utils';
import { extractJars } from './extract';

interface Artifact {
  id: string;
  version: string;
  classifier: string;
}

interface DownloadOptions {
  output: string;
  filter?: string;
  extract?: boolean;
  extractOutput?: string;
  extractPatterns?: string[];
}

/**
 * Validate that an artifact id/version is safe to use in file names and URLs.
 * Prevents command/path injection from attacker-controlled P2 metadata.
 */
interface ArtifactPart {
  value: string;
  field: string;
}

function safeArtifactPart(part: ArtifactPart): string {
  if (!/^[A-Za-z0-9_.-]+$/.test(part.value) || /[\r\n]/.test(part.value)) {
    throw new Error(
      `Unsafe P2 artifact ${part.field}: contains invalid characters`,
    );
  }
  return part.value;
}

/**
 * Parse artifacts.xml from P2 repository
 */
function parseArtifacts(xml: string): Artifact[] {
  const artifacts: Artifact[] = [];
  const regex =
    /<artifact classifier='([^']+)' id='([^']+)' version='([^']+)'>/g;
  let match;

  while ((match = regex.exec(xml)) !== null) {
    artifacts.push({
      classifier: match[1],
      id: match[2],
      version: match[3],
    });
  }

  return artifacts;
}

interface ArtifactFilterMatch {
  id: string;
  pattern: string;
}

function artifactMatchesFilter(match: ArtifactFilterMatch): boolean {
  if (!match.pattern.includes('*')) {
    return match.id.startsWith(match.pattern);
  }

  // Escape regex metacharacters in user-supplied filter before expanding the
  // glob wildcard. Prevents regex-injection when the filter contains characters
  // like '.', '+', '(' etc.
  const escaped = match.pattern.replaceAll(
    /[.+?^${}()|[\]\\/]/g,
    String.raw`\$&`,
  );
  const regex = new RegExp('^' + escaped.replaceAll('*', '.*') + '$');
  return regex.test(match.id);
}

interface ArtifactSelection {
  bundles: Artifact[];
  filter?: string;
}

function filterArtifactBundles(selection: ArtifactSelection): Artifact[] {
  if (!selection.filter) return selection.bundles;

  const patterns = selection.filter
    .split(',')
    .map((pattern) => pattern.trim())
    .filter((pattern) => pattern.length > 0);
  const filtered = selection.bundles.filter((artifact) =>
    patterns.some((pattern) =>
      artifactMatchesFilter({ id: artifact.id, pattern }),
    ),
  );
  console.log(
    `🎯 Filtered to ${filtered.length} plugins matching: ${selection.filter}`,
  );
  return filtered;
}

type ArtifactDownloadStatus = 'downloaded' | 'skipped' | 'failed';

interface ArtifactDownloadResult {
  status: ArtifactDownloadStatus;
  jarFile?: string;
}

interface ArtifactDownloadContext {
  repoUrl: string;
  pluginsDir: string;
}

function downloadArtifact(
  artifact: Artifact,
  context: ArtifactDownloadContext,
): ArtifactDownloadResult {
  try {
    safeArtifactPart({ value: artifact.classifier, field: 'classifier' });
    const id = safeArtifactPart({ value: artifact.id, field: 'id' });
    const version = safeArtifactPart({
      value: artifact.version,
      field: 'version',
    });
    const fileName = `${id}_${version}.jar`;
    const targetPath = join(context.pluginsDir, fileName);

    if (existsSync(targetPath)) {
      return { status: 'skipped', jarFile: targetPath };
    }

    const url = `${context.repoUrl}/plugins/${fileName}`;
    const tempPath = `${targetPath}.${process.pid}.download`;
    rmSync(tempPath, { force: true });
    try {
      execOutput('wget', ['-q', urlArg(url), '-O', pathArg(tempPath)]);
      renameSync(tempPath, targetPath);
    } catch (error) {
      rmSync(tempPath, { force: true });
      throw error;
    }
    return { status: 'downloaded', jarFile: targetPath };
  } catch {
    console.error(`\n   ❌ Failed: ${artifact.id}`);
    return { status: 'failed' };
  }
}

interface ArtifactDownloadSummary {
  downloaded: number;
  skipped: number;
  failed: number;
  selectedJarFiles: string[];
}

function downloadArtifacts(
  artifacts: Artifact[],
  context: ArtifactDownloadContext,
): ArtifactDownloadSummary {
  const summary: ArtifactDownloadSummary = {
    downloaded: 0,
    skipped: 0,
    failed: 0,
    selectedJarFiles: [],
  };

  for (let i = 0; i < artifacts.length; i++) {
    const artifact = artifacts[i];
    process.stdout.write(
      `\r   Downloading ${i + 1}/${artifacts.length}: ${artifact.id.slice(0, 50).padEnd(50)}`,
    );
    const result = downloadArtifact(artifact, context);
    if (result.status === 'downloaded') {
      summary.downloaded += 1;
    } else if (result.status === 'skipped') {
      summary.skipped += 1;
    } else {
      summary.failed += 1;
    }
    if (result.jarFile) {
      summary.selectedJarFiles.push(result.jarFile);
    }
  }

  return summary;
}

/**
 * Download P2 repository metadata and optionally plugins
 */
export async function download(
  repoUrl: string,
  options: DownloadOptions,
): Promise<void> {
  const { output, filter, extract, extractOutput, extractPatterns } = options;

  console.log(`🔧 P2 Repository Download`);
  console.log(`   Repository: ${repoUrl}`);
  console.log(`   Output: ${output}`);
  console.log('');

  ensureDir(output);

  // Always re-download metadata (small files, may have updates)
  const artifactsJar = join(output, 'artifacts.jar');
  console.log('📥 Downloading artifacts.jar...');
  execOutput('wget', [
    '-q',
    urlArg(`${repoUrl}/artifacts.jar`),
    '-O',
    pathArg(artifactsJar),
  ]);

  const contentJar = join(output, 'content.jar');
  console.log('📥 Downloading content.jar...');
  execOutput('wget', [
    '-q',
    urlArg(`${repoUrl}/content.jar`),
    '-O',
    pathArg(contentJar),
  ]);

  // Parse artifacts
  const xml = execOutput('unzip', [
    '-p',
    pathArg(artifactsJar),
    'artifacts.xml',
  ]);
  const artifacts = parseArtifacts(xml);
  const bundles = artifacts.filter((a) => a.classifier === 'osgi.bundle');

  console.log(`📋 Found ${bundles.length} plugins`);

  const toDownload = filterArtifactBundles({ bundles, filter });
  if (toDownload.length === 0) {
    console.log('⚠️  No plugins to download');
    return;
  }

  // Download plugins
  const pluginsDir = join(output, 'plugins');
  ensureDir(pluginsDir);
  const summary = downloadArtifacts(toDownload, { repoUrl, pluginsDir });
  const { downloaded, skipped, failed, selectedJarFiles } = summary;

  console.log('\n');
  console.log(`   Downloaded: ${downloaded}`);
  console.log(`   Skipped: ${skipped}`);
  console.log(`   Failed: ${failed}`);
  console.log(`   Location: ${pluginsDir}`);

  if (failed > 0) {
    throw new Error(
      `Failed to download ${failed} P2 plugin artifact(s); refusing to extract an incomplete repository snapshot`,
    );
  }
  console.log('✅ Download complete!');

  // Extract if requested
  if (extract) {
    console.log('');
    await extractJars(pluginsDir, {
      output: extractOutput || join(output, 'extracted'),
      patterns: extractPatterns, // undefined = extract all
      jarFiles: selectedJarFiles,
    });
  }
}
