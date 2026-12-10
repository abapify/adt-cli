import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SourceVersionRef } from '@abapify/adt-client';
import type { TransportSourceManifest } from '@abapify/adk';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import { createAdtFlowService } from '../src/service';

const TRANSPORT = 'DEVK900001';
const PRIOR_TRANSPORT = 'DEVK800001';
const STRUCTURE_NAME = 'Z_DEMO_STRUCT';
const STRUCTURE_URI = '/sap/bc/adt/ddic/structures/z_demo_struct';
const HEAD_SOURCE =
  "@EndUserText.label : 'Demo structure'\ndefine structure z_demo_struct {\n  key_field   : abap.char(10);\n  value_field : abap.char(40);\n}\n";
const BASE_SOURCE =
  "@EndUserText.label : 'Demo structure'\ndefine structure z_demo_struct {\n  key_field : abap.char(10);\n}\n";

const headVersion: SourceVersionRef = {
  id: '00002',
  ordinal: 0,
  sourceUri: '/sap/bc/adt/repository/source/versions/00002/content',
  transports: [TRANSPORT],
};
const baseVersion: SourceVersionRef = {
  id: '00001',
  ordinal: 1,
  sourceUri: '/sap/bc/adt/repository/source/versions/00001/content',
  transports: [PRIOR_TRANSPORT],
};

/**
 * A DDIC structure CTS row keeps its main type `TABL` while the resolved
 * repository owner carries the `TABL/DS` subtype: unlike `PROG/I` (a
 * separate repository owner), a structure IS the R3TR TABL object.
 */
function structureManifest(): TransportSourceManifest {
  const inventory = [
    {
      pgmid: 'R3TR',
      type: 'TABL',
      name: STRUCTURE_NAME,
      wbtype: 'TABL/DS',
      objFunc: '',
      sourceTransport: TRANSPORT,
    },
  ];
  const repositoryObject = {
    pgmid: 'R3TR',
    type: 'TABL/DS',
    name: STRUCTURE_NAME,
    packageName: 'ZPACKAGE',
  };

  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory,
    inventoryResolutions: [
      {
        outcome: 'resolved' as const,
        object: { pgmid: 'R3TR', type: 'TABL', name: STRUCTURE_NAME },
        sourceTransport: TRANSPORT,
        repositoryObject,
      },
    ],
    entries: [
      {
        object: { pgmid: 'R3TR', type: 'TABL', name: STRUCTURE_NAME },
        repositoryObject,
        component: {
          id: 'main',
          sourceUri: `${STRUCTURE_URI}/source/main`,
          versionsUri: `${STRUCTURE_URI}/source/main/versions`,
        },
        sourceTransport: TRANSPORT,
        changeKind: 'modified',
        exact: true,
        base: baseVersion,
        head: headVersion,
      },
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

describe('TABL/DS structure materialization', () => {
  it('materializes a DDIC structure checkout under its R3TR/TABL identity', async () => {
    const manifest = structureManifest();
    const workspace = await mkdtemp(join(tmpdir(), 'cts-tabl-fixture-'));
    workspaces.push(workspace);
    const service = createAdtFlowService({
      format: abapgitFormatPlugin,
      buildManifest: async () => manifest,
      readSource: async (selected) =>
        selected.id === headVersion.id ? HEAD_SOURCE : BASE_SOURCE,
      loadObject: async (identity) => ({
        object: {
          name: identity.name,
          language: 'EN',
          description: 'Demo structure',
          fetchText: async () => undefined,
        },
        packagePath: ['ZPACKAGE'],
      }),
    });
    const config = { format: { id: 'abapgit' } };

    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      mode: 'base',
      verifyInventory: true,
      config,
    });
    expect(
      await readFile(join(workspace, 'src/z_demo_struct.tabl.xml'), 'utf8'),
    ).toContain('INTTAB');

    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      verifyInventory: true,
      config,
    });

    expect(
      await readFile(join(workspace, 'src/z_demo_struct.tabl.xml'), 'utf8'),
    ).toContain('VALUE_FIELD');
    expect(result.skipped).toEqual([]);
    expect(result.inventory).toHaveLength(1);
    expect(result.inventoryResolutions).toHaveLength(1);
    expect(result.inventoryResolutions?.[0]).toMatchObject({
      outcome: 'resolved',
      // Checkout results fold the resolved TABL/DS owner to the canonical
      // main type — the single boundary every downstream report consumer
      // reads (the raw TABL/DS owner is asserted in adk manifest tests and
      // the coverage assessment).
      repositoryObject: { pgmid: 'R3TR', type: 'TABL', name: STRUCTURE_NAME },
    });
    const descriptor = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    );
    expect(descriptor.objects).toEqual([
      '.adt/objects/TABL/z_demo_struct.tabl.adt.json',
    ]);
    const objectDescriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/TABL/z_demo_struct.tabl.adt.json'),
        'utf8',
      ),
    );
    // The TABL/DS owner persists under the canonical R3TR/TABL descriptor
    // identity, so coverage and refresh runs match it without omissions.
    expect(objectDescriptor.identity).toMatchObject({
      canonical: `R3TR/TABL/${STRUCTURE_NAME}`,
      pgmid: 'R3TR',
      type: 'TABL',
      name: STRUCTURE_NAME,
    });
    expect(descriptor.incomplete).toBeUndefined();
  });
});
