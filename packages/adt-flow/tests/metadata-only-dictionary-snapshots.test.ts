import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import { createAdtFlowService } from '../src/service';
import {
  createFlowCheckoutReport,
  createFlowPartialReport,
} from '../src/checkout-report';

const TRANSPORT = 'DEVK900001';
const PACKAGE = 'ZPACKAGE';

const workspaces: string[] = [];

afterEach(async () => {
  await Promise.all(
    workspaces
      .splice(0)
      .map((workspace) => rm(workspace, { recursive: true, force: true })),
  );
});

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'adt-flow-dict-'));
  workspaces.push(root);
  return root;
}

type DictionaryType = 'DOMA' | 'DTEL' | 'TTYP';

function entry(type: DictionaryType, name: string) {
  return {
    object: { pgmid: 'R3TR', type, name, packageName: PACKAGE },
    component: { id: 'metadata' },
    sourceTransport: TRANSPORT,
    changeKind: 'metadata-snapshot' as const,
    exact: false,
    diagnostic: {
      code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' as const,
      message:
        'The object exposes no immutable source versions; only active head metadata can be materialized as an inexact snapshot.',
    },
  };
}

function dictionaryManifest(
  objects: readonly { type: DictionaryType; name: string }[],
): TransportSourceManifest {
  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory: objects.map(({ type, name }) => ({
      pgmid: 'R3TR',
      type,
      name,
      wbtype: type,
      objFunc: '',
      sourceTransport: TRANSPORT,
    })),
    inventoryResolutions: objects.map(({ type, name }) => ({
      outcome: 'resolved' as const,
      object: { pgmid: 'R3TR', type, name },
      sourceTransport: TRANSPORT,
      repositoryObject: { pgmid: 'R3TR', type, name },
    })),
    entries: objects.map(({ type, name }) => entry(type, name)),
  };
}

function dictionaryObject(type: string, name: string): Record<string, unknown> {
  if (type === 'DOMA') {
    return {
      name,
      description: 'Domain snapshot',
      masterLanguage: 'EN',
      dataSync: {
        language: 'EN',
        content: {
          typeInformation: { datatype: 'CHAR', length: 10, decimals: 0 },
          outputInformation: {
            length: 10,
            lowercase: true,
            signExists: false,
          },
          valueInformation: { valueTableRef: {}, fixValues: {} },
        },
      },
    };
  }
  if (type === 'DTEL') {
    return {
      name,
      description: 'Data element snapshot',
      language: 'EN',
      masterLanguage: 'EN',
      dataSync: {
        language: 'EN',
        dataElement: {
          typeKind: 'domain',
          typeName: 'ZDOMA_SNAPSHOT',
          shortFieldLabel: 'Short',
          shortFieldLength: 10,
          mediumFieldLabel: 'Medium',
          mediumFieldLength: 20,
          longFieldLabel: 'Long',
          longFieldLength: 40,
          headingFieldLabel: 'Heading',
          headingFieldLength: 55,
        },
      },
    };
  }
  return {
    name,
    description: 'Table type snapshot',
    dataSync: {
      language: 'EN',
      accessType: 'standard',
      primaryKey: { definition: 'standard', kind: 'nonUnique' },
      rowType: {
        typeKind: 'predefinedAbapType',
        builtInType: { dataType: 'STRING' },
      },
    },
  };
}

function dependencies(manifest: TransportSourceManifest) {
  return {
    format: abapgitFormatPlugin,
    buildManifest: vi.fn(async () => manifest),
    readSource: vi.fn(async () => {
      throw new Error('metadata snapshots must not read immutable source');
    }),
    loadObject: vi.fn(async (identity: { type: string; name: string }) => ({
      object: dictionaryObject(identity.type, identity.name),
      packagePath: [PACKAGE],
      metadataCalls: 1,
    })),
  };
}

const config = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
};

describe('metadata-only dictionary snapshots', () => {
  it('materializes DOMA, DTEL, and TTYP through abapGit serializers with explicit caveats', async () => {
    const root = await workspace();
    const manifest = dictionaryManifest([
      { type: 'DOMA', name: 'ZDOMA_SNAPSHOT' },
      { type: 'DTEL', name: 'ZDTEL_SNAPSHOT' },
      { type: 'TTYP', name: 'ZTTYP_SNAPSHOT' },
    ]);
    const ports = dependencies(manifest);
    const service = createAdtFlowService(ports);

    const result = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(result.skipped).toEqual([]);
    expect(result.caveats).toEqual([
      {
        object: 'DOMA/ZDOMA_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
      {
        object: 'DTEL/ZDTEL_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
      {
        object: 'TTYP/ZTTYP_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(3);

    const expectations = [
      {
        path: 'src/zdoma_snapshot.doma.xml',
        serializer: 'LCL_OBJECT_DOMA',
        tag: '<DOMNAME>ZDOMA_SNAPSHOT</DOMNAME>',
      },
      {
        path: 'src/zdtel_snapshot.dtel.xml',
        serializer: 'LCL_OBJECT_DTEL',
        tag: '<ROLLNAME>ZDTEL_SNAPSHOT</ROLLNAME>',
      },
      {
        path: 'src/zttyp_snapshot.ttyp.xml',
        serializer: 'LCL_OBJECT_TTYP',
        tag: '<TYPENAME>ZTTYP_SNAPSHOT</TYPENAME>',
      },
    ];
    for (const expected of expectations) {
      const content = await readFile(join(root, expected.path), 'utf8');
      expect(content).toContain(expected.serializer);
      expect(content).toContain(expected.tag);
      expect(content).toContain('<abapGit');
      expect(content).not.toContain('adtcore:');
    }

    const descriptorText = await readFile(
      join(root, '.adt/objects/DOMA/zdoma_snapshot.doma.adt.json'),
      'utf8',
    );
    const descriptor = JSON.parse(descriptorText) as {
      selections: unknown[];
      caveats?: unknown[];
      ownedFiles: Record<string, unknown>[];
    };
    expect(descriptor.selections).toEqual([]);
    expect(descriptor.caveats).toEqual([
      {
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(descriptor.ownedFiles).toHaveLength(1);
    expect(Object.keys(descriptor.ownedFiles[0]!).sort()).toEqual([
      'hash',
      'path',
      'role',
    ]);
    expect(descriptorText).not.toContain('DD01V');
    expect(descriptorText).not.toContain('asx:abap');

    const report = createFlowCheckoutReport(result);
    expect(report.caveats).toEqual(result.caveats);
    expect(createFlowPartialReport(result).caveats).toEqual(result.caveats);

    const second = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      config,
    });
    expect(ports.buildManifest).toHaveBeenCalledTimes(2);
    expect(ports.loadObject).toHaveBeenCalledTimes(6);
    expect(second.fastPath).toBe('none');
    expect(second.caveats).toEqual(result.caveats);
  });

  it('fails base mode closed and reports a precise omission only with partial opt-in', async () => {
    const root = await workspace();
    const manifest = dictionaryManifest([
      { type: 'DTEL', name: 'ZDTEL_SNAPSHOT' },
    ]);
    const ports = dependencies(manifest);
    const service = createAdtFlowService(ports);

    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT],
        mode: 'base',
        verifyInventory: true,
        config,
      }),
    ).rejects.toMatchObject({ code: 'manifest_inexact' });
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });

    const partial = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'base',
      partial: true,
      verifyInventory: true,
      config,
    });
    expect(partial.skipped).toEqual([
      {
        object: 'DTEL/ZDTEL_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(partial.caveats).toBeUndefined();
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('indexes metadata snapshots as explicit omissions rather than materialized state', async () => {
    const root = await workspace();
    const manifest = dictionaryManifest([
      { type: 'TTYP', name: 'ZTTYP_SNAPSHOT' },
    ]);
    const ports = dependencies(manifest);
    const service = createAdtFlowService(ports);

    const result = await service.index({
      root,
      transports: [TRANSPORT],
      config,
    });

    expect(result.indexedOnly).toBe(true);
    expect(result.skipped).toEqual([
      {
        object: 'TTYP/ZTTYP_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(result.caveats).toBeUndefined();
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    const descriptorText = await readFile(
      join(root, '.adt/objects/TTYP/zttyp_snapshot.ttyp.adt.json'),
      'utf8',
    );
    const descriptor = JSON.parse(descriptorText) as {
      state: string;
      omissions?: unknown[];
      ownedFiles: unknown[];
    };
    expect(descriptor.state).toBe('omitted');
    expect(descriptor.ownedFiles).toEqual([]);
    expect(descriptor.omissions).toEqual([
      {
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(descriptorText).not.toContain('DD40V');
    expect(ports.loadObject).not.toHaveBeenCalled();
  });

  it('keeps DEVC as a typed package-boundary omission', async () => {
    const root = await workspace();
    const manifest: TransportSourceManifest = {
      requestedTransports: [TRANSPORT],
      scopeTransports: [TRANSPORT],
      inventory: [
        {
          pgmid: 'R3TR',
          type: 'DEVC',
          name: PACKAGE,
          wbtype: 'DEVC',
          objFunc: '',
          sourceTransport: TRANSPORT,
        },
      ],
      entries: [
        {
          object: {
            pgmid: 'R3TR',
            type: 'DEVC',
            name: PACKAGE,
            packageName: 'ZROOT',
          },
          component: { id: 'object' },
          sourceTransport: TRANSPORT,
          changeKind: 'unsupported',
          exact: false,
          diagnostic: {
            code: 'PACKAGE_BOUNDARY_UNSUPPORTED',
            message:
              'Package materialization requires package-boundary semantics and is not supported by metadata-only dictionary snapshots.',
          },
        },
      ],
    };
    const ports = dependencies(manifest);
    const service = createAdtFlowService(ports);

    const result = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      verifyInventory: true,
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: 'DEVC/ZPACKAGE',
        component: 'object',
        diagnostic: 'PACKAGE_BOUNDARY_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(result.caveats).toBeUndefined();
    await expect(
      readFile(join(root, 'src/package.devc.xml'), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
