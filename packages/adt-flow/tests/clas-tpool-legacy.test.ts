/**
 * End-to-end CLAS/PX checkout in legacy abapGit mode: a transport carrying
 * a padded LIMU/REPT class-pool leaf (`*===CP`, materialized `CLAS/PX`)
 * folds under its `R3TR/CLAS/<NAME>` owner alongside the class main and
 * definitions parts, materializes the text symbols as `ID = 'I'` TPOOL
 * items inside `<name>.clas.xml`, preserves the existing `.clas.abap` on
 * later partial checkouts, and passes coverage assessment with zero
 * omissions.
 */

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SourceVersionRef } from '@abapify/adt-client';
import type { TransportSourceManifest } from '@abapify/adk';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import { assessFlowCheckoutCoverage } from '../src/coverage-assessment';
import { sha256 } from '../src/deterministic';
import { createAdtFlowService } from '../src/service';

const TRANSPORT = 'DEVK900301';
const CLASS_NAME = 'ZCL_DEMO_TEXT';
const PADDED_LEAF = `${CLASS_NAME.padEnd(30, '=')}CP`;
const CLASS_URI = '/sap/bc/adt/oo/classes/zcl_demo_text';
const SYMBOLS_SOURCE_URI =
  '/sap/bc/adt/textelements/classes/zcl_demo_text/source/symbols';

const MAIN_SOURCE =
  'CLASS zcl_demo_text DEFINITION PUBLIC.\nPUBLIC SECTION.\nMETHODS demo.\nENDCLASS.\nCLASS zcl_demo_text IMPLEMENTATION.\nMETHOD demo.\nENDMETHOD.\nENDCLASS.\n';
const MAIN2_SOURCE =
  'CLASS zcl_demo_text DEFINITION PUBLIC.\nPUBLIC SECTION.\nMETHODS demo.\nMETHODS demo2.\nENDCLASS.\nCLASS zcl_demo_text IMPLEMENTATION.\nMETHOD demo.\nENDMETHOD.\nMETHOD demo2.\nENDMETHOD.\nENDCLASS.\n';
const DEFINITIONS_SOURCE =
  'CLASS zcl_demo_text DEFINITION PUBLIC.\nPUBLIC SECTION.\nMETHODS demo.\nENDCLASS.\n';
const SYMBOLS_SOURCE = '@MaxLength:12\r\n001=Demo symbol\r\n002=Second symbol';

function versionPair(
  headId: string,
  baseId: string,
): { head: SourceVersionRef; base: SourceVersionRef } {
  return {
    head: {
      id: headId,
      ordinal: 0,
      sourceUri: `/sap/bc/adt/repository/source/versions/${headId}/content`,
      transports: [TRANSPORT],
    },
    base: {
      id: baseId,
      ordinal: 1,
      sourceUri: `/sap/bc/adt/repository/source/versions/${baseId}/content`,
      transports: ['DEVK900300'],
    },
  };
}

const mainVersions = versionPair('00002', '00001');
const main2Versions = versionPair('00032', '00031');
const definitionsVersions = versionPair('00012', '00011');
const symbolsVersions = versionPair('00022', '00021');
const baseMainVersions = versionPair('00042', '00041');
const addedSymbolsVersions = versionPair('00052', '00051');

const SOURCES_BY_VERSION_ID: Record<string, string> = {
  [mainVersions.head.id]: MAIN_SOURCE,
  [main2Versions.head.id]: MAIN2_SOURCE,
  [definitionsVersions.head.id]: DEFINITIONS_SOURCE,
  [symbolsVersions.head.id]: SYMBOLS_SOURCE,
  [baseMainVersions.base.id]: MAIN_SOURCE,
  [baseMainVersions.head.id]: MAIN2_SOURCE,
  [addedSymbolsVersions.head.id]: SYMBOLS_SOURCE,
};

const classRepositoryObject = {
  pgmid: 'R3TR',
  type: 'CLAS',
  name: CLASS_NAME,
  packageName: 'ZPACKAGE',
};

const classTextPoolRepositoryObject = {
  pgmid: 'R3TR',
  type: 'CLAS/PX',
  name: CLASS_NAME,
  packageName: 'ZPACKAGE',
};

type ManifestEntry = TransportSourceManifest['entries'][number];

function mainEntry(versions: {
  head: SourceVersionRef;
  base: SourceVersionRef;
}): ManifestEntry {
  return {
    object: { pgmid: 'LIMU', type: 'CLSD', name: CLASS_NAME },
    repositoryObject: classRepositoryObject,
    component: {
      id: 'main',
      sourceUri: `${CLASS_URI}/source/main`,
      versionsUri: `${CLASS_URI}/source/main/versions`,
    },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: versions.base,
    head: versions.head,
  };
}

function definitionsEntry(): ManifestEntry {
  return {
    object: { pgmid: 'LIMU', type: 'CINC', name: CLASS_NAME },
    repositoryObject: classRepositoryObject,
    component: {
      id: 'definitions',
      sourceUri: `${CLASS_URI}/source/definitions`,
      versionsUri: `${CLASS_URI}/source/definitions/versions`,
    },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: definitionsVersions.base,
    head: definitionsVersions.head,
  };
}

function symbolsEntry(): ManifestEntry {
  return {
    object: { pgmid: 'LIMU', type: 'REPT', name: PADDED_LEAF },
    repositoryObject: classTextPoolRepositoryObject,
    component: {
      id: 'symbols',
      sourceUri: SYMBOLS_SOURCE_URI,
      versionsUri: `${SYMBOLS_SOURCE_URI}/versions`,
    },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: symbolsVersions.base,
    head: symbolsVersions.head,
  };
}

const INVENTORY: TransportSourceManifest['inventory'] = [
  {
    pgmid: 'R3TR',
    type: 'CLAS',
    name: CLASS_NAME,
    wbtype: 'CLAS',
    uri: CLASS_URI,
    objFunc: '',
    sourceTransport: TRANSPORT,
  },
  {
    pgmid: 'LIMU',
    type: 'CLSD',
    name: CLASS_NAME,
    wbtype: 'CLAS/OC',
    uri: CLASS_URI,
    objFunc: '',
    sourceTransport: TRANSPORT,
  },
  {
    pgmid: 'LIMU',
    type: 'REPT',
    name: PADDED_LEAF,
    wbtype: 'CLAS/PX',
    uri: '/sap/bc/adt/textelements/classes/zcl_demo_text',
    objFunc: '',
    sourceTransport: TRANSPORT,
  },
];

function manifest(entries: ManifestEntry[]): TransportSourceManifest {
  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory: INVENTORY,
    inventoryResolutions: INVENTORY.map(({ pgmid, type, name }) => ({
      outcome: 'resolved' as const,
      object: { pgmid, type, name },
      sourceTransport: TRANSPORT,
      repositoryObject:
        type === 'REPT' ? classTextPoolRepositoryObject : classRepositoryObject,
    })),
    entries,
  };
}

const workspaces: string[] = [];

afterEach(async () => {
  await Promise.all(
    workspaces
      .splice(0)
      .map((workspace) => rm(workspace, { recursive: true, force: true })),
  );
});

function tpoolItemsOf(xml: string): Array<Record<string, string>> {
  const parsed = abapgitFormatPlugin.getHandler('CLAS')?.schema.parse(xml) as {
    abapGit?: { abap?: { values?: Record<string, unknown> } };
  };
  const values = parsed.abapGit?.abap?.values;
  if (values === undefined) {
    throw new Error('Expected abapGit values in the serialized .clas.xml');
  }
  const raw = (values['TPOOL'] as { item?: unknown } | undefined)?.item;
  if (raw === undefined) return [];
  return Array.isArray(raw)
    ? (raw as Array<Record<string, string>>)
    : [raw as Record<string, string>];
}

const EXPECTED_TPOOL_ITEMS = [
  { ID: 'I', KEY: '001', ENTRY: 'Demo symbol', LENGTH: '12' },
  { ID: 'I', KEY: '002', ENTRY: 'Second symbol', LENGTH: '13' },
];

describe('legacy abapgit CLAS text-pool checkout', () => {
  it('materializes LIMU/REPT *===CP symbols into .clas.xml TPOOL with zero omissions', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'cts-clas-tpool-'));
    workspaces.push(workspace);
    const current = manifest([
      mainEntry(mainVersions),
      definitionsEntry(),
      symbolsEntry(),
    ]);
    const service = createAdtFlowService({
      format: abapgitFormatPlugin,
      buildManifest: async () => current,
      readSource: async (selected) => {
        const source = SOURCES_BY_VERSION_ID[selected.id];
        if (source === undefined) {
          throw new Error(`unexpected source version ${selected.id}`);
        }
        return source;
      },
      loadObject: async (identity) => ({
        object: {
          name: identity.name,
          dataSync: {
            name: identity.name,
            language: 'EN',
            description: 'Demo class',
            include: [{ includeType: 'main' }],
          },
          getIncludeSource: async () => {
            throw new Error('mutable source read forbidden');
          },
        },
        packagePath: ['ZPACKAGE'],
      }),
    });
    const config = { format: { id: 'abapgit' } };

    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      verifyInventory: true,
      config,
    });

    expect(result.skipped).toEqual([]);

    const read = (relative: string) =>
      readFile(join(workspace, relative), 'utf8');

    await expect(read('src/zcl_demo_text.clas.abap')).resolves.toBe(
      MAIN_SOURCE,
    );
    await expect(read('src/zcl_demo_text.clas.locals_def.abap')).resolves.toBe(
      DEFINITIONS_SOURCE,
    );

    const clasXml = await read('src/zcl_demo_text.clas.xml');
    expect(clasXml).toContain('<CLSNAME>ZCL_DEMO_TEXT</CLSNAME>');
    expect(clasXml).toContain('<TPOOL>');
    expect(tpoolItemsOf(clasXml)).toEqual(EXPECTED_TPOOL_ITEMS);

    // The folded REPT owner is reported as the class identity.
    const reptResolution = result.inventoryResolutions?.find(
      (row) => row.object.type === 'REPT',
    );
    expect(reptResolution).toMatchObject({
      outcome: 'resolved',
      object: { pgmid: 'LIMU', type: 'REPT', name: PADDED_LEAF },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: CLASS_NAME,
      },
    });

    const descriptors = (
      await Promise.all(
        result.descriptors.map(async (path) => JSON.parse(await read(path))),
      )
    ).filter((candidate) => candidate?.identity?.canonical !== undefined);
    expect(descriptors).toHaveLength(1);
    const descriptor = descriptors[0];
    expect(descriptor.identity.canonical).toBe(`R3TR/CLAS/${CLASS_NAME}`);
    expect(
      descriptor.selections.map(
        (selection: { component: string }) => selection.component,
      ),
    ).toEqual(expect.arrayContaining(['main', 'definitions', 'symbols']));

    const fileEvidence = new Map<string, string | null>();
    for (const owned of descriptor.ownedFiles) {
      fileEvidence.set(owned.path, sha256(await read(owned.path)));
    }
    const assessment = assessFlowCheckoutCoverage({
      report: {
        schemaVersion: 1,
        coverageVersion: 1,
        mode: result.mode,
        requestedTransports: result.requestedTransports,
        scopeTransports: result.scopeTransports,
        descriptors: result.descriptors,
        indexedOnly: false,
        skipped: result.skipped,
        inventory: result.inventory,
        inventoryResolutions: result.inventoryResolutions,
      },
      descriptors,
      fileEvidence,
    });

    expect(assessment.status).toBe('complete');
    if (assessment.status === 'complete') {
      expect(assessment.omissions).toEqual([]);
      expect(assessment.inventory).toEqual({ entries: 3, mapped: 3 });
    }
  });

  it('preserves existing .clas.abap companions and TPOOL on a main-only checkout', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'cts-clas-tpool-partial-'));
    workspaces.push(workspace);
    let current = manifest([
      mainEntry(mainVersions),
      definitionsEntry(),
      symbolsEntry(),
    ]);
    const service = createAdtFlowService({
      format: abapgitFormatPlugin,
      buildManifest: async () => current,
      readSource: async (selected) => {
        const source = SOURCES_BY_VERSION_ID[selected.id];
        if (source === undefined) {
          throw new Error(`unexpected source version ${selected.id}`);
        }
        return source;
      },
      loadObject: async (identity) => ({
        object: {
          name: identity.name,
          dataSync: {
            name: identity.name,
            language: 'EN',
            description: 'Demo class',
            include: [{ includeType: 'main' }],
          },
          getIncludeSource: async () => {
            throw new Error('mutable source read forbidden');
          },
        },
        packagePath: ['ZPACKAGE'],
      }),
    });
    const config = { format: { id: 'abapgit' } };
    const read = (relative: string) =>
      readFile(join(workspace, relative), 'utf8');

    const first = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config,
    });
    expect(first.skipped).toEqual([]);
    await expect(read('src/zcl_demo_text.clas.abap')).resolves.toBe(
      MAIN_SOURCE,
    );

    // A second transport carries only the new main part; the exact-head
    // fast path is keyed on transport descriptors, so a fresh transport
    // number is what forces the full materialization path.
    const secondTransport = 'DEVK900302';
    current = {
      requestedTransports: [secondTransport],
      scopeTransports: [secondTransport],
      inventory: INVENTORY.map((row) => ({
        ...row,
        sourceTransport: secondTransport,
      })),
      inventoryResolutions: INVENTORY.map(({ pgmid, type, name }) => ({
        outcome: 'resolved' as const,
        object: { pgmid, type, name },
        sourceTransport: secondTransport,
        repositoryObject:
          type === 'REPT'
            ? classTextPoolRepositoryObject
            : classRepositoryObject,
      })),
      entries: [
        { ...mainEntry(main2Versions), sourceTransport: secondTransport },
      ],
    };
    const second = await service.checkout({
      root: workspace,
      transports: [secondTransport],
      config,
    });

    expect(second.skipped).toEqual([]);
    await expect(read('src/zcl_demo_text.clas.abap')).resolves.toBe(
      MAIN2_SOURCE,
    );
    await expect(read('src/zcl_demo_text.clas.locals_def.abap')).resolves.toBe(
      DEFINITIONS_SOURCE,
    );
    expect(tpoolItemsOf(await read('src/zcl_demo_text.clas.xml'))).toEqual(
      EXPECTED_TPOOL_ITEMS,
    );

    const descriptor = JSON.parse(
      await read('.adt/objects/CLAS/zcl_demo_text.clas.adt.json'),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      identity: { canonical: `R3TR/CLAS/${CLASS_NAME}` },
      selections: [
        { component: 'definitions', versionId: definitionsVersions.head.id },
        { component: 'main', versionId: main2Versions.head.id },
        { component: 'symbols', versionId: symbolsVersions.head.id },
      ],
    });
  });

  it('clears stale TPOOL on a base-boundary checkout when symbols were added later', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'cts-clas-tpool-base-'));
    workspaces.push(workspace);
    let current = manifest([
      mainEntry(mainVersions),
      definitionsEntry(),
      symbolsEntry(),
    ]);
    const service = createAdtFlowService({
      format: abapgitFormatPlugin,
      buildManifest: async () => current,
      readSource: async (selected) => {
        const source = SOURCES_BY_VERSION_ID[selected.id];
        if (source === undefined) {
          throw new Error(`unexpected source version ${selected.id}`);
        }
        return source;
      },
      loadObject: async (identity) => ({
        object: {
          name: identity.name,
          dataSync: {
            name: identity.name,
            language: 'EN',
            description: 'Demo class',
            include: [{ includeType: 'main' }],
          },
          getIncludeSource: async () => {
            throw new Error('mutable source read forbidden');
          },
        },
        packagePath: ['ZPACKAGE'],
      }),
    });
    const config = { format: { id: 'abapgit' } };
    const read = (relative: string) =>
      readFile(join(workspace, relative), 'utf8');

    const first = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config,
    });
    expect(first.skipped).toEqual([]);
    expect(tpoolItemsOf(await read('src/zcl_demo_text.clas.xml'))).toEqual(
      EXPECTED_TPOOL_ITEMS,
    );

    // A later transport adds the class text symbols; its base boundary
    // therefore has no symbols part, so the stale TPOOL items must clear.
    const secondTransport = 'DEVK900302';
    const symbolsAddedEntry: ManifestEntry = {
      object: { pgmid: 'LIMU', type: 'REPT', name: PADDED_LEAF },
      repositoryObject: classTextPoolRepositoryObject,
      component: {
        id: 'symbols',
        sourceUri: SYMBOLS_SOURCE_URI,
        versionsUri: `${SYMBOLS_SOURCE_URI}/versions`,
      },
      sourceTransport: secondTransport,
      changeKind: 'added',
      exact: true,
      head: addedSymbolsVersions.head,
    };
    current = {
      requestedTransports: [secondTransport],
      scopeTransports: [secondTransport],
      inventory: INVENTORY.map((row) => ({
        ...row,
        sourceTransport: secondTransport,
      })),
      inventoryResolutions: INVENTORY.map(({ pgmid, type, name }) => ({
        outcome: 'resolved' as const,
        object: { pgmid, type, name },
        sourceTransport: secondTransport,
        repositoryObject:
          type === 'REPT'
            ? classTextPoolRepositoryObject
            : classRepositoryObject,
      })),
      entries: [
        {
          ...mainEntry(baseMainVersions),
          sourceTransport: secondTransport,
        },
        symbolsAddedEntry,
      ],
    };
    const second = await service.checkout({
      root: workspace,
      transports: [secondTransport],
      mode: 'base',
      config,
    });

    expect(second.skipped).toEqual([]);
    await expect(read('src/zcl_demo_text.clas.abap')).resolves.toBe(
      MAIN_SOURCE,
    );
    expect(tpoolItemsOf(await read('src/zcl_demo_text.clas.xml'))).toEqual([]);

    const descriptor = JSON.parse(
      await read('.adt/objects/CLAS/zcl_demo_text.clas.adt.json'),
    );
    expect(descriptor.state).toBe('present');
    expect(descriptor.selections).toContainEqual(
      expect.objectContaining({
        component: 'main',
        versionId: baseMainVersions.base.id,
      }),
    );
    expect(
      descriptor.selections.some(
        (selection: { component: string; versionId?: string }) =>
          selection.component === 'symbols' &&
          selection.versionId === addedSymbolsVersions.head.id,
      ),
    ).toBe(false);
  });

  it('ignores a configured external preservedClasXml on an unowned checkout', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'cts-clas-tpool-external-'));
    workspaces.push(workspace);
    const externalPreservedXml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS" serializer_version="v1.0.0">',
      '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
      '<asx:values>',
      '<VSEOCLASS><CLSNAME>ZCL_OTHER</CLSNAME><LANGU>E</LANGU></VSEOCLASS>',
      '<TPOOL>',
      '<item><ID>I</ID><KEY>001</KEY><ENTRY>External symbol</ENTRY><LENGTH>15</LENGTH></item>',
      '</TPOOL>',
      '</asx:values>',
      '</asx:abap>',
      '</abapGit>',
      '',
    ].join('\n');
    const current = manifest([mainEntry(mainVersions), definitionsEntry()]);
    const service = createAdtFlowService({
      format: abapgitFormatPlugin,
      buildManifest: async () => current,
      readSource: async (selected) => {
        const source = SOURCES_BY_VERSION_ID[selected.id];
        if (source === undefined) {
          throw new Error(`unexpected source version ${selected.id}`);
        }
        return source;
      },
      loadObject: async (identity) => ({
        object: {
          name: identity.name,
          dataSync: {
            name: identity.name,
            language: 'EN',
            description: 'Demo class',
            include: [{ includeType: 'main' }],
          },
          getIncludeSource: async () => {
            throw new Error('mutable source read forbidden');
          },
        },
        packagePath: ['ZPACKAGE'],
      }),
    });
    const config = {
      format: {
        id: 'abapgit',
        options: { preservedClasXml: externalPreservedXml },
      },
    };

    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config,
    });

    expect(result.skipped).toEqual([]);
    const clasXml = await readFile(
      join(workspace, 'src/zcl_demo_text.clas.xml'),
      'utf8',
    );
    expect(tpoolItemsOf(clasXml)).toEqual([]);
  });
});
