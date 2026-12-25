/**
 * Companion-file deserialization tests — FORM tdlines_{lang}.xml,
 * SMIM binary payload, IATU .html side file.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AbapGitInvalidProgPropertiesCompanionError,
  AbapGitUnsupportedTextPoolImportError,
  deserialize,
} from '../../src/lib/deserializer.ts';
import { unwrapData } from '../../src/lib/handlers/base.ts';
import type { FileTree } from '@abapify/adt-plugin';
import * as fs from 'node:fs';
import * as path from 'node:path';

function createMockFileTree(fixturesDir: string): FileTree {
  const files = new Map<string, string>();

  function collectFiles(dir: string, prefix = '') {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        collectFiles(fullPath, relativePath);
      } else {
        files.set(relativePath, fs.readFileSync(fullPath, 'utf-8'));
      }
    }
  }
  collectFiles(fixturesDir);

  function matchGlob(pattern: string, filePath: string): boolean {
    const pat = pattern.startsWith('**/') ? pattern.slice(3) : pattern;
    const parts = pat.split('*');
    let pos = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      if (i === 0 && !filePath.startsWith(part)) return false;
      const idx = filePath.indexOf(part, pos);
      if (idx === -1) return false;
      pos = idx + part.length;
    }
    const last = parts[parts.length - 1];
    return !last || pat.endsWith('*') || filePath.endsWith(last);
  }

  return {
    root: fixturesDir,
    glob: async (pattern: string) =>
      Array.from(files.keys()).filter((f) => matchGlob(pattern, f)),
    read: async (filePath: string) => {
      const content = files.get(filePath);
      if (content === undefined) throw new Error(`File not found: ${filePath}`);
      return content;
    },
    readBuffer: async (filePath: string) => {
      const content = files.get(filePath);
      if (content === undefined) throw new Error(`File not found: ${filePath}`);
      return Buffer.from(content);
    },
    exists: async (filePath: string) => files.has(filePath),
    readdir: async (dirPath: string) => {
      const prefix = dirPath ? `${dirPath}/` : '';
      const entries = new Set<string>();
      for (const filePath of files.keys()) {
        if (filePath.startsWith(prefix)) {
          entries.add(filePath.slice(prefix.length).split('/')[0]);
        }
      }
      return Array.from(entries);
    },
  };
}

const mockClient = {} as never;
const fixturesDir = path.join(import.meta.dirname, '..', 'fixtures');

async function collect(fileTree: FileTree) {
  const objects = [];
  for await (const obj of deserialize(fileTree, mockClient)) {
    objects.push(obj);
  }
  return objects;
}

describe('companion file deserialization', () => {
  it('FORM: restores tdlines from {name}.form.tdlines_e.xml', async () => {
    const objects = await collect(
      createMockFileTree(path.join(fixturesDir, 'form')),
    );

    assert.strictEqual(objects.length, 1);
    const data = unwrapData<Record<string, unknown>>(objects[0]);
    assert.strictEqual(objects[0].name, 'ZTEST_FORM');
    assert.ok(data.tdlines);
    const tdlines = data.tdlines as Record<
      string,
      Array<{ line?: string; format?: string }>
    >;
    assert.strictEqual(tdlines.EN.length, 2);
    assert.deepStrictEqual(tdlines.EN[0], {
      line: 'Hello from tdlines',
      format: '*',
    });
  });

  it('SMIM: restores base64 content from {name}.smim.{filename}', async () => {
    const objects = await collect(
      createMockFileTree(path.join(fixturesDir, 'smim')),
    );

    assert.strictEqual(objects.length, 1);
    const data = unwrapData<Record<string, unknown>>(objects[0]);
    assert.strictEqual(data.fileName, 'ztest_mime.png');
    assert.strictEqual(typeof data.content, 'string');
    assert.ok(Buffer.from(data.content as string, 'base64').length > 0);
  });

  it('IATU: restores html from {name}.iatu.html', async () => {
    const objects = await collect(
      createMockFileTree(path.join(fixturesDir, 'iatu')),
    );

    assert.strictEqual(objects.length, 1);
    const data = unwrapData<Record<string, unknown>>(objects[0]);
    assert.strictEqual(objects[0].name, 'ZTEST_TPL');
    assert.ok((data.html as string).includes('<h1>Test template</h1>'));
  });

  it('SMIM: restores a binary companion for an AFF-encoded namespaced object', async () => {
    const objects = await collect(
      createMockFileTree(path.join(fixturesDir, 'smim-namespaced')),
    );

    assert.strictEqual(objects.length, 1);
    assert.strictEqual(objects[0].name, '/NMSPC/ZMIME');
    const data = unwrapData<Record<string, unknown>>(objects[0]);
    assert.strictEqual(typeof data.content, 'string');
    assert.ok(Buffer.from(data.content as string, 'base64').length > 0);
  });

  it('PROG/PX: fails loudly instead of silently dropping .properties payloads', async () => {
    await assert.rejects(
      collect(
        createMockFileTree(
          path.join(
            import.meta.dirname,
            'fixtures',
            'prog-textpool-properties',
          ),
        ),
      ),
      (error: unknown) =>
        error instanceof AbapGitUnsupportedTextPoolImportError &&
        error.code === 'ABAPGIT_PROG_TEXTPOOL_IMPORT_UNSUPPORTED',
    );
  });

  describe('invalid PROG .properties companions fail closed', () => {
    const invalidCases: Array<[string, string]> = [
      ['uppercase language suffix', 'prog-properties-uppercase-lang'],
      ['unknown text-pool segment', 'prog-properties-invalid-segment'],
      ['malformed language token', 'prog-properties-invalid-lang'],
      ['empty text-pool segment', 'prog-properties-empty-segment'],
      [
        'namespaced object with uppercase language',
        'prog-properties-namespaced',
      ],
    ];
    for (const [label, fixture] of invalidCases) {
      it(`rejects ${label} instead of attaching a binary companion`, async () => {
        await assert.rejects(
          collect(
            createMockFileTree(
              path.join(import.meta.dirname, 'fixtures', fixture),
            ),
          ),
          (error: unknown) =>
            error instanceof AbapGitInvalidProgPropertiesCompanionError &&
            error.code === 'ABAPGIT_PROG_PROPERTIES_COMPANION_INVALID',
        );
      });
    }
  });

  it('SMIM: keeps a legitimate .properties MIME payload as a binary companion', async () => {
    const objects = await collect(
      createMockFileTree(
        path.join(import.meta.dirname, 'fixtures', 'smim-properties-companion'),
      ),
    );

    assert.strictEqual(objects.length, 1);
    const data = unwrapData<Record<string, unknown>>(objects[0]);
    assert.strictEqual(data.fileName, 'config.properties');
    assert.strictEqual(typeof data.content, 'string');
    assert.strictEqual(
      Buffer.from(data.content as string, 'base64').toString('utf-8'),
      'mime-payload-bytes',
    );
  });
});
