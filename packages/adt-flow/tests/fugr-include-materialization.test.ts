/**
 * End-to-end FUGR/I checkout: a transport carrying an embedded
 * function-group include (LIMU/REPS, FUGR/I) folds under its
 * `R3TR/FUGR/<group>` owner alongside the group's function module,
 * materializes `<group>.fugr.<include>.abap` + `.xml`, and passes
 * coverage assessment with zero omissions.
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

const TRANSPORT = 'DEVK900101';
const GROUP = 'ZFG_DEMO';
const FM_NAME = 'ZFM_DEMO_CALC';
const INCLUDE_NAME = 'LZFG_DEMOF01';
const GROUP_URI = '/sap/bc/adt/functions/groups/zfg_demo';
const FM_URI = `${GROUP_URI}/fmodules/zfm_demo_calc`;
const INCLUDE_URI = `${GROUP_URI}/includes/lzfg_demof01`;

const TOP_SOURCE = 'DATA demo_top TYPE i.\n';
const FM_SOURCE = 'FUNCTION zfm_demo_calc.\n  demo_result = 1.\nENDFUNCTION.\n';
const INCLUDE_SOURCE = 'FORM demo_include.\nENDFORM.\n';

function versionPair(
  headId: string,
  baseId: string,
): {
  head: SourceVersionRef;
  base: SourceVersionRef;
} {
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
      transports: ['DEVK900100'],
    },
  };
}

const groupVersions = versionPair('00002', '00001');
const fmVersions = versionPair('00012', '00011');
const includeVersions = versionPair('00022', '00021');

const SOURCES_BY_VERSION_ID: Record<string, string> = {
  [groupVersions.head.id]: TOP_SOURCE,
  [fmVersions.head.id]: FM_SOURCE,
  [includeVersions.head.id]: INCLUDE_SOURCE,
};

const repositoryObject = {
  pgmid: 'R3TR',
  type: 'FUGR',
  name: GROUP,
  packageName: 'ZPACKAGE',
};

function fugrTransportManifest(): TransportSourceManifest {
  const inventory = [
    {
      pgmid: 'R3TR',
      type: 'FUGR',
      name: GROUP,
      wbtype: 'FUGR',
      uri: GROUP_URI,
      objFunc: '',
      sourceTransport: TRANSPORT,
    },
    {
      pgmid: 'LIMU',
      type: 'FUNC',
      name: FM_NAME,
      wbtype: 'FUGR/FF',
      uri: FM_URI,
      objFunc: '',
      sourceTransport: TRANSPORT,
    },
    {
      pgmid: 'LIMU',
      type: 'REPS',
      name: INCLUDE_NAME,
      wbtype: 'FUGR/I',
      uri: INCLUDE_URI,
      objFunc: '',
      sourceTransport: TRANSPORT,
    },
  ];
  const entry = (
    object: { pgmid: string; type: string; name: string },
    component: { id: string; sourceUri: string; versionsUri: string },
    versions: { head: SourceVersionRef; base: SourceVersionRef },
  ) => ({
    object,
    repositoryObject,
    component,
    sourceTransport: TRANSPORT,
    changeKind: 'modified' as const,
    exact: true,
    base: versions.base,
    head: versions.head,
  });
  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory,
    inventoryResolutions: inventory.map(({ pgmid, type, name }) => ({
      outcome: 'resolved' as const,
      object: { pgmid, type, name },
      sourceTransport: TRANSPORT,
      repositoryObject,
    })),
    entries: [
      entry(
        { pgmid: 'R3TR', type: 'FUGR', name: GROUP },
        {
          id: 'main',
          sourceUri: `${GROUP_URI}/source/main`,
          versionsUri: `${GROUP_URI}/source/main/versions`,
        },
        groupVersions,
      ),
      entry(
        { pgmid: 'LIMU', type: 'FUNC', name: FM_NAME },
        {
          id: 'zfm_demo_calc',
          sourceUri: `${FM_URI}/source/main`,
          versionsUri: `${FM_URI}/source/main/versions`,
        },
        fmVersions,
      ),
      entry(
        { pgmid: 'LIMU', type: 'REPS', name: INCLUDE_NAME },
        {
          id: 'include:lzfg_demof01',
          sourceUri: `${INCLUDE_URI}/source/main`,
          versionsUri: `${INCLUDE_URI}/source/main/versions`,
        },
        includeVersions,
      ),
    ],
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

describe('FUGR/I transport checkout', () => {
  it('materializes the embedded include under its function group with zero omissions', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'cts-fugr-include-'));
    workspaces.push(workspace);
    const service = createAdtFlowService({
      format: abapgitFormatPlugin,
      buildManifest: async () => fugrTransportManifest(),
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
          description: 'Demo function group',
          dataSync: {
            name: identity.name,
            description: 'Demo function group',
            fixPointArithmetic: false,
          },
          getSource: async () => {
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

    await expect(read('src/zfg_demo.fugr.lzfg_demof01.abap')).resolves.toBe(
      INCLUDE_SOURCE,
    );
    const includeXml = await read('src/zfg_demo.fugr.lzfg_demof01.xml');
    expect(includeXml).toContain('<NAME>LZFG_DEMOF01</NAME>');
    expect(includeXml).toContain('<SUBC>I</SUBC>');

    await expect(read('src/zfg_demo.fugr.zfm_demo_calc.abap')).resolves.toBe(
      FM_SOURCE,
    );
    await expect(read('src/zfg_demo.fugr.lzfg_demotop.abap')).resolves.toBe(
      TOP_SOURCE,
    );

    const mainXml = await read('src/zfg_demo.fugr.xml');
    expect(mainXml).toContain('<SOBJ_NAME>LZFG_DEMOF01</SOBJ_NAME>');
    expect(mainXml).toContain('<FUNCNAME>ZFM_DEMO_CALC</FUNCNAME>');
    expect(mainXml).not.toContain('<FUNCNAME>LZFG_DEMOF01</FUNCNAME>');

    // Coverage assessment over the persisted checkout report.
    const transportReport = JSON.parse(await read(`.adt/tr/${TRANSPORT}.json`));
    expect(transportReport.objects).toHaveLength(1);
    expect(transportReport.incomplete).toBeUndefined();
    const descriptors = (
      await Promise.all(
        result.descriptors.map(async (path) => JSON.parse(await read(path))),
      )
    ).filter((candidate) => candidate?.identity?.canonical !== undefined);
    expect(descriptors).toHaveLength(1);
    const descriptor = descriptors[0];
    expect(descriptor.identity.canonical).toBe(`R3TR/FUGR/${GROUP}`);
    expect(
      descriptor.selections.map(
        (selection: { component: string }) => selection.component,
      ),
    ).toEqual(
      expect.arrayContaining(['main', 'zfm_demo_calc', 'include:lzfg_demof01']),
    );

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
});
