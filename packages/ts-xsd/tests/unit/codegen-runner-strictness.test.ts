/**
 * Regression tests for fail-closed schema codegen input handling.
 */

import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCodegen } from '../../src/codegen/runner';
import type { CodegenConfig } from '../../src/codegen/types';

function fixtureRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ts-xsd-codegen-strictness-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(root, name), content);
  }
  return root;
}

function config(): CodegenConfig {
  return {
    sources: {
      test: {
        xsdDir: '.',
        outputDir: 'out',
        schemas: ['main'],
        autoLink: true,
      },
    },
    generators: [],
  };
}

describe('runCodegen input strictness', () => {
  it('rejects malformed XML in a discovered dependency', async () => {
    const root = fixtureRoot({
      'main.xsd': `<?xml version="1.0"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:test">
  <xs:include schemaLocation="broken.xsd"/>
</xs:schema>`,
      'broken.xsd': `<?xml version="1.0"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:test">
  <xs:element name="broken" type="xs:string" maxOccurs="1""/>
</xs:schema>`,
    });

    try {
      await assert.rejects(
        runCodegen(config(), { rootDir: root }),
        /Failed to parse broken for dependency discovery/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('records a missing imported schema and skips partial output', async () => {
    const root = fixtureRoot({
      'main.xsd': `<?xml version="1.0"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:test">
  <xs:import namespace="urn:missing" schemaLocation="missing.xsd"/>
</xs:schema>`,
    });

    try {
      const result = await runCodegen(
        {
          ...config(),
          generators: [
            {
              name: 'probe',
              transform: () => [{ path: 'generated.txt', content: 'output' }],
            },
          ],
        },
        { rootDir: root },
      );
      assert.equal(result.errors.length, 1);
      assert.equal(result.files.length, 0);
      assert.equal(existsSync(join(root, 'out', 'generated.txt')), false);
      assert.match(
        result.errors[0]?.error.message ?? '',
        /Failed to load schema: missing\.xsd/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not delete outputs during a dry run', async () => {
    const root = fixtureRoot({
      'main.xsd': `<?xml version="1.0"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:test"/>`,
    });
    const staleOutput = join(root, 'out', 'stale.txt');
    mkdirSync(join(root, 'out'), { recursive: true });
    writeFileSync(staleOutput, 'stale');
    let hookSawDryRun = false;

    try {
      await runCodegen(
        {
          ...config(),
          clean: true,
          beforeAll({ dryRun }) {
            hookSawDryRun = dryRun;
          },
        },
        { rootDir: root, dryRun: true },
      );

      assert.equal(hookSawDryRun, true);
      assert.equal(existsSync(staleOutput), true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
