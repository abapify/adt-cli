import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface DownloadTarget {
  command?: string;
  dependsOn?: string[];
}

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const project = JSON.parse(
  readFileSync(join(projectRoot, 'project.json'), 'utf-8'),
) as { targets?: { download?: DownloadTarget } };

describe('ADT schema download toolchain', () => {
  it('invokes the built p2 entrypoint after its explicit Nx build dependency', () => {
    const download = project.targets?.download;

    expect(download?.dependsOn).toContain('p2-cli:build');
    // Fresh bun installs cannot link a bin whose target is generated after install.
    expect(download?.command).toContain(
      'node ../../tools/p2-cli/dist/cli.mjs download',
    );
    expect(download?.command).not.toContain('npx p2 ');
  });
});
