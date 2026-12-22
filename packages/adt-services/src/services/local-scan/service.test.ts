/**
 * Service-level regression coverage for the transport-agnostic local
 * repository object scanner. CLI-level behavior (filtering, sorting,
 * output formatting, stream contract) is proven through `lsCommand` in
 * adt-cli's tests; these tests pin the extracted scanning seam itself.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectRepositoryFormat, scanLocalRepository } from './service';
import { createConcurrencyLimiter } from './concurrency';

const directories: string[] = [];
const ABAPGIT_MARKER_CONTENT = 'abapgit test fixture\n';

async function makeDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'adt-local-scan-'));
  directories.push(directory);
  return directory;
}

async function makeAbapgitRepository(): Promise<string> {
  const directory = await makeDirectory();
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally creates fixture directories under the unique temporary directory it created.
  await mkdir(join(directory, 'src'), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
  await writeFile(
    join(directory, '.abapgit.xml'),
    ABAPGIT_MARKER_CONTENT,
    'utf8',
  );
  return directory;
}

function affMetadata(formatVersion: string): string {
  return JSON.stringify({
    formatVersion,
    header: {
      description: 'test object',
      originalLanguage: 'en',
    },
  });
}

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('detectRepositoryFormat', () => {
  it('detects abapgit via root .abapgit.xml', async () => {
    const directory = await makeAbapgitRepository();
    expect(await detectRepositoryFormat(directory)).toBe('abapgit');
  });

  it('detects abapgit via src/.abapgit.xml', async () => {
    const directory = await makeDirectory();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally creates fixture directories under the unique temporary directory it created.
    await mkdir(join(directory, 'src'), { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
    await writeFile(
      join(directory, 'src', '.abapgit.xml'),
      ABAPGIT_MARKER_CONTENT,
      'utf8',
    );
    expect(await detectRepositoryFormat(directory)).toBe('abapgit');
  });

  it('detects AFF via json metadata with AFF shape', async () => {
    const directory = await makeDirectory();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally creates fixture directories under the unique temporary directory it created.
    await mkdir(join(directory, 'src'), { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
    await writeFile(
      join(directory, 'src', 'zcl_test.clas.json'),
      affMetadata('2'),
      'utf8',
    );
    expect(await detectRepositoryFormat(directory)).toBe('aff');
  });

  it('returns unknown for a directory without evidence', async () => {
    const directory = await makeDirectory();
    expect(await detectRepositoryFormat(directory)).toBe('unknown');
  });
});

describe('scanLocalRepository', () => {
  it('scans abapgit objects into ADT URIs', async () => {
    const directory = await makeAbapgitRepository();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
    await writeFile(
      join(directory, 'src', 'zcl_test.clas.abap'),
      'CLASS zcl_test DEFINITION.\n',
      'utf8',
    );

    const scan = await scanLocalRepository({ dir: directory });

    expect(scan.format).toBe('abapgit');
    expect(scan.objects).toEqual([
      {
        uri: '/sap/bc/adt/oo/classes/zcl_test',
        type: 'CLAS',
        name: 'ZCL_TEST',
        path: 'src/zcl_test.clas.abap',
      },
    ]);
    expect(scan.diagnostics).toEqual([]);
  });

  it('scans AFF objects into ADT URIs with namespace normalization', async () => {
    const directory = await makeDirectory();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally creates fixture directories under the unique temporary directory it created.
    await mkdir(join(directory, 'src'), { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
    await writeFile(
      join(directory, 'src', '(ns)zif_test.intf.json'),
      affMetadata('2'),
      'utf8',
    );

    const scan = await scanLocalRepository({ dir: directory });

    expect(scan.format).toBe('aff');
    expect(scan.objects).toEqual([
      {
        uri: `/sap/bc/adt/oo/interfaces/${encodeURIComponent('/ns/zif_test')}`,
        type: 'INTF',
        name: '/NS/ZIF_TEST',
        path: 'src/(ns)zif_test.intf.json',
      },
    ]);
  });

  it('returns unknown format with no objects for undetectable repositories', async () => {
    const directory = await makeDirectory();
    const scan = await scanLocalRepository({ dir: directory });
    expect(scan).toEqual({ format: 'unknown', objects: [], diagnostics: [] });
  });

  it('honors an explicit format override without detection', async () => {
    const directory = await makeDirectory();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally creates fixture directories under the unique temporary directory it created.
    await mkdir(join(directory, 'src'), { recursive: true });
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
    await writeFile(
      join(directory, 'src', 'zcl_test.clas.abap'),
      'CLASS zcl_test DEFINITION.\n',
      'utf8',
    );

    const scan = await scanLocalRepository({
      dir: directory,
      format: 'abapgit',
    });

    expect(scan.format).toBe('abapgit');
    expect(scan.objects).toHaveLength(1);
    expect(scan.objects[0]?.type).toBe('CLAS');
  });

  it('returns sorted deduplicated diagnostics as structured data', async () => {
    const directory = await makeAbapgitRepository();
    // Two ENHO source files without metadata each produce a diagnostic.
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
    await writeFile(
      join(directory, 'src', 'zzb.enho.mut.abap'),
      '* mut\n',
      'utf8',
    );
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test intentionally writes fixture files under the unique temporary directory it created.
    await writeFile(
      join(directory, 'src', 'zza.enho.mut.abap'),
      '* mut\n',
      'utf8',
    );

    const scan = await scanLocalRepository({ dir: directory });

    expect(scan.objects).toEqual([]);
    expect(scan.diagnostics).toHaveLength(2);
    expect(scan.diagnostics[0]?.startsWith('Skipping ENHO')).toBe(true);
    const sorted = [...scan.diagnostics].sort((a, b) => a.localeCompare(b));
    expect(scan.diagnostics).toEqual(sorted);
  });
});

describe('createConcurrencyLimiter', () => {
  it('bounds concurrent task execution', async () => {
    const limit = createConcurrencyLimiter(2);
    let active = 0;
    let maxActive = 0;

    await Promise.all(
      Array.from({ length: 12 }, () =>
        limit(async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setImmediate(resolve));
          active -= 1;
        }),
      ),
    );

    expect(maxActive).toBeLessThanOrEqual(2);
  });

  it('rejects non-positive limits', () => {
    expect(() => createConcurrencyLimiter(0)).toThrow(
      'concurrency limit must be a positive integer',
    );
  });
});
