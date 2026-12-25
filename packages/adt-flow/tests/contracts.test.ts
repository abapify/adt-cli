import { describe, expect, it } from 'vitest';
import {
  encodeObjectName,
  flowConfigSchema,
  objectDescriptorPath,
  objectIdentity,
  objectDescriptorSchema,
  transportDescriptorSchema,
} from '../src';
import {
  findDivergedOwnedPath,
  planRepositoryChanges,
  safeRelativePath,
} from '../src/repository';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';

import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('flow contracts', () => {
  it('normalizes a deterministic bounded config', () => {
    expect(
      flowConfigSchema.parse({
        format: { id: 'abapgit' },
        concurrency: { metadata: 1, sources: 32 },
      }),
    ).toMatchObject({ format: { id: 'abapgit' } });
    expect(() =>
      flowConfigSchema.parse({
        format: { id: 'abapgit' },
        concurrency: { sources: 33 },
      }),
    ).toThrow();
  });

  it('keeps safe names readable and encodes namespace names reversibly', () => {
    expect(encodeObjectName('ZCL_SAMPLE')).toBe('zcl_sample');
    expect(encodeObjectName('/ACME/CL_SAMPLE')).toMatch(/^~/);
    expect(encodeObjectName('/ACME/CL_SAMPLE')).not.toContain('/');
  });

  it('creates a unique descriptor path within an explicit type directory', () => {
    expect(
      objectDescriptorPath(
        objectIdentity({ pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_SAMPLE' }),
      ),
    ).toBe('.adt/objects/CLAS/zcl_sample.clas.adt.json');
  });

  it('preserves the ADT subtype on the identity while normalizing the main type', () => {
    const identity = objectIdentity({
      pgmid: 'R3TR',
      type: 'PROG/I',
      name: 'ZDEMO_INCL_01',
    });
    expect(identity).toMatchObject({
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_INCL_01',
      canonical: 'R3TR/PROG/ZDEMO_INCL_01',
      adtType: 'PROG/I',
    });
    expect(objectDescriptorPath(identity)).toBe(
      '.adt/objects/PROG/zdemo_incl_01.prog.adt.json',
    );
  });

  it('folds a TABL/DS structure subtype onto the R3TR/TABL descriptor identity', () => {
    // Unlike PROG/I (a separate repository owner), a DDIC structure IS the
    // R3TR TABL object: the descriptor and coverage identity stay
    // R3TR/TABL/<NAME> while the subtype routes loadObject to the
    // structures endpoint model.
    const identity = objectIdentity({
      pgmid: 'R3TR',
      type: 'TABL/DS',
      name: 'Z_DEMO_STRUCT',
    });
    expect(identity).toMatchObject({
      pgmid: 'R3TR',
      type: 'TABL',
      name: 'Z_DEMO_STRUCT',
      canonical: 'R3TR/TABL/Z_DEMO_STRUCT',
      adtType: 'TABL/DS',
    });
    expect(objectDescriptorPath(identity)).toBe(
      '.adt/objects/TABL/z_demo_struct.tabl.adt.json',
    );
  });

  it('omits adtType for plain main types without a subtype', () => {
    const identity = objectIdentity({
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_PROG_01',
    });
    expect(identity).toMatchObject({
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_PROG_01',
      canonical: 'R3TR/PROG/ZDEMO_PROG_01',
    });
    expect(identity.adtType).toBeUndefined();
  });

  it('rejects unknown descriptor schema versions and unsafe paths', () => {
    expect(objectDescriptorSchema.safeParse({ schemaVersion: 2 }).success).toBe(
      false,
    );
    expect(() => safeRelativePath('../outside')).toThrow();
    expect(() => safeRelativePath('src\\outside')).toThrow();
  });

  it('accepts component-scoped deletion evidence on transport descriptors', () => {
    const componentDeletion = {
      pgmid: 'R3TR',
      type: 'PROG/PX',
      name: 'ZTEXTPOOL_NOINDEX',
      component: 'headings',
      sourceTransport: 'DEVK900001',
    } as const;
    const descriptor = {
      schemaVersion: 1,
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      componentDeletions: [componentDeletion],
      objects: [],
      configDigest: '0'.repeat(64),
      formatDigest: '0'.repeat(64),
    } as const;

    expect(transportDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(
      transportDescriptorSchema.safeParse({
        ...descriptor,
        componentDeletions: [],
      }).success,
    ).toBe(false);
    expect(
      transportDescriptorSchema.safeParse({
        ...descriptor,
        componentDeletions: [{ ...componentDeletion, component: '' }],
      }).success,
    ).toBe(false);
  });

  it('accepts caveat evidence only on present object descriptors', () => {
    const descriptor = {
      schemaVersion: 1,
      formatVersion: 1,
      identity: {
        canonical: 'R3TR/DOMA/ZDOMA_SNAPSHOT',
        pgmid: 'R3TR',
        type: 'DOMA',
        name: 'ZDOMA_SNAPSHOT',
      },
      state: 'present',
      packagePath: ['ZPACKAGE'],
      selections: [],
      ownedFiles: [],
      caveats: [
        {
          component: 'metadata',
          diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
          sourceTransport: 'DEVK900001',
        },
      ],
      configDigest: '0'.repeat(64),
      formatDigest: '0'.repeat(64),
    } as const;

    expect(objectDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(
      objectDescriptorSchema.safeParse({ ...descriptor, state: 'deleted' })
        .success,
    ).toBe(false);
    expect(
      objectDescriptorSchema.safeParse({
        ...descriptor,
        state: 'omitted',
        omissions: [
          {
            component: 'metadata',
            diagnostic: 'SOURCE_COMPONENTS_UNAVAILABLE',
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('rejects portable case collisions before writes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adt-flow-contract-'));
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(join(root, 'src/ZCL_SAMPLE.clas.abap'), 'existing');
      await expect(
        planRepositoryChanges(
          root,
          [
            {
              path: 'src/zcl_sample.clas.abap',
              content: 'desired',
              role: 'source',
              sourceComponent: 'main',
              owner: 'R3TR/CLAS/ZCL_SAMPLE',
            },
          ],
          new Set(),
        ),
      ).rejects.toMatchObject({ code: 'path_collision' });
      expect(
        await readFile(join(root, 'src/ZCL_SAMPLE.clas.abap'), 'utf8'),
      ).toBe('existing');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports the first owned path whose recorded content no longer matches', async () => {
    const root = await mkdtemp(join(tmpdir(), 'adt-flow-contract-'));
    try {
      await writeFile(join(root, 'owned.txt'), 'changed');
      await expect(
        findDivergedOwnedPath(root, [
          { path: 'owned.txt', hash: 'recorded-hash' },
        ]),
      ).resolves.toBe('owned.txt');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
