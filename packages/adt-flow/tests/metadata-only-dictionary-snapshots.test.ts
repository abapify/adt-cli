import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import { assessFlowCheckoutCoverage } from '../src';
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

type MetadataSnapshotType =
  | 'DOMA'
  | 'DTEL'
  | 'ENHO'
  | 'MSAG'
  | 'PARA'
  | 'SICF'
  | 'SKTD'
  | 'SRVB'
  | 'SUSH'
  | 'SUSO'
  | 'TRAN'
  | 'TTYP';

function entry(type: MetadataSnapshotType, name: string) {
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

function snapshotManifest(
  objects: readonly { type: MetadataSnapshotType; name: string }[],
): TransportSourceManifest {
  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory: objects.map(({ type, name }) => ({
      pgmid: 'R3TR',
      type,
      name,
      wbtype: type === 'ENHO' ? 'ENHO/XHH' : type,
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

function snapshotObject(type: string, name: string): Record<string, unknown> {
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
  if (type === 'PARA') {
    return {
      name,
      dataSync: {
        name,
        type: 'PARA/R',
        description: 'Parameter snapshot',
        language: 'EN',
        masterLanguage: 'EN',
        userValue: 'user-state',
        currentValue: 'current-state',
        packageRef: { name: PACKAGE },
      },
    };
  }
  if (type === 'TRAN') {
    return {
      name,
      dataSync: {
        name,
        type: 'TRAN/T',
        description: 'Transaction snapshot',
        language: 'en',
        masterLanguage: 'en',
        packageRef: { name: PACKAGE },
        transactionType: 'D',
        programName: 'ZTRAN_PROGRAM',
        dynproNumber: '0100',
        texts: [{ language: 'en', text: 'Transaction snapshot' }],
      },
    };
  }
  if (type === 'SUSO') {
    return {
      name,
      dataSync: {
        name,
        type: 'SUSO/B',
        description: 'Authorization snapshot',
        language: 'EN',
        masterLanguage: 'EN',
        packageRef: { name: PACKAGE },
        authClass: 'ZCLS',
        fields: ['ACTVT', 'OBJECT'],
      },
    };
  }
  if (type === 'SUSH') {
    return {
      name,
      dataSync: {
        name,
        type: 'SUSH',
        description: 'Authorization default snapshot',
        language: 'EN',
        masterLanguage: 'EN',
        packageRef: { name: PACKAGE },
        displayName: 'Demo authorization default',
        usobx: [
          {
            name: 'ZFM_DEMO_AUTH',
            type: 'RF',
            object: 'S_DEMO_A',
            okFlag: 'X',
          },
        ],
        usobt: [
          {
            name: 'ZFM_DEMO_AUTH',
            type: 'RF',
            object: 'S_DEMO_A',
            field: 'ACTVT',
            low: '01',
          },
        ],
      },
    };
  }
  if (type === 'ENHO') {
    return {
      name,
      type: 'ENHO/XHH',
      description: 'Enhancement implementation snapshot',
      dataSync: {
        name,
        type: 'ENHO/XHH',
        description: 'Enhancement implementation snapshot',
        packageRef: { name: PACKAGE },
      },
    };
  }
  if (type === 'SICF') {
    // A classic CTS key pads the ICF service name to 15 characters with
    // internal ASCII spaces before the 25-character parent GUID.
    const icfName = name.includes(' ') ? name.slice(0, 15).trimEnd() : 'ZTEST';
    const icfParentGuid = name.includes(' ') ? name.slice(15) : 'PARENTGUID';
    return {
      name,
      dataSync: {
        name,
        type: 'HTTP',
        description: 'HTTP service snapshot',
        language: 'E',
        masterLanguage: 'EN',
        packageRef: { name: PACKAGE },
        icfName,
        icfParentGuid,
        parent: icfParentGuid,
        url: `/sap/bc/${icfName.toLowerCase()}`,
        handlerClass: 'ZCL_TEST_HANDLER',
        handlerOrder: '7',
        handlers: [{ handler: 'ZCL_TEST_HANDLER', order: '7' }],
      },
    };
  }
  if (type === 'SRVB') {
    return {
      name,
      dataSync: {
        name,
        type: 'SRVB/SVB',
        description: 'Service binding snapshot',
        language: 'EN',
        masterLanguage: 'EN',
        packageRef: { name: PACKAGE },
        binding: { type: 'odataV4', version: '4', category: 'ui' },
        services: [
          {
            name: `${name}_O4`,
            versions: [
              { serviceVersion: '0001', serviceDefinition: 'ZDEMO_SRVD' },
            ],
          },
        ],
      },
    };
  }
  if (type === 'SKTD') {
    return {
      name,
      dataSync: {
        name,
        type: 'SKTD',
        description: 'Knowledge transfer snapshot',
        language: 'EN',
        masterLanguage: 'EN',
        responsible: 'TESTUSER',
        abapLanguageVersion: 'standard',
        packageRef: { name: PACKAGE },
        refObject: {
          uri: '/sap/bc/adt/oo/classes/zcl_demo_subject',
          type: 'CLAS/OC',
          name: 'ZCL_DEMO_SUBJECT',
          description: 'Demo subject class',
        },
      },
    };
  }
  if (type === 'MSAG') {
    return {
      name,
      description: 'Message class snapshot',
      language: 'EN',
      masterLanguage: 'EN',
      messages: [
        {
          number: '001',
          text: 'Message snapshot text',
          language: 'EN',
        },
      ],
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
      object: snapshotObject(identity.type, identity.name),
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
    const manifest = snapshotManifest([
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

  it('materializes direct R3TR MSAG through the abapGit plugin without payload duplication in .adt', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
      { type: 'MSAG', name: 'ZMSAG_SNAPSHOT' },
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
        object: 'MSAG/ZMSAG_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'MSAG', name: 'ZMSAG_SNAPSHOT' }),
    );

    const content = await readFile(
      join(root, 'src/zmsag_snapshot.msag.xml'),
      'utf8',
    );
    expect(content).toContain('LCL_OBJECT_MSAG');
    expect(content).toContain('<ARBGB>ZMSAG_SNAPSHOT</ARBGB>');
    expect(content).toContain('<MSGNR>001</MSGNR>');
    expect(content).toContain('<TEXT>Message snapshot text</TEXT>');
    expect(content).toContain('<abapGit');
    expect(content).not.toContain('adtcore:');

    const descriptorText = await readFile(
      join(root, '.adt/objects/MSAG/zmsag_snapshot.msag.adt.json'),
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
    expect(descriptorText).not.toContain('Message snapshot text');
    expect(descriptorText).not.toContain('asx:abap');
    expect(descriptorText).not.toContain('adtcore:');

    const second = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      config,
    });
    expect(ports.buildManifest).toHaveBeenCalledTimes(2);
    expect(ports.loadObject).toHaveBeenCalledTimes(2);
    expect(second.fastPath).toBe('none');
    expect(second.caveats).toEqual(result.caveats);
  });

  it('materializes discovery-loaded direct R3TR PARA through abapGit without session state or .adt payload duplication', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
      { type: 'PARA', name: 'ZPARA_SNAPSHOT' },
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
        object: 'PARA/ZPARA_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'PARA', name: 'ZPARA_SNAPSHOT' }),
    );

    const content = await readFile(
      join(root, 'src/zpara_snapshot.para.xml'),
      'utf8',
    );
    expect(content).toContain('LCL_OBJECT_PARA');
    expect(content).toContain('<PARAMID>ZPARA_SNAPSHOT</PARAMID>');
    expect(content).toContain('<SPRACHE>E</SPRACHE>');
    expect(content).toContain('<PARTEXT>Parameter snapshot</PARTEXT>');
    expect(content).not.toContain('user-state');
    expect(content).not.toContain('current-state');
    expect(content).not.toContain('adtcore:');

    const descriptorText = await readFile(
      join(root, '.adt/objects/PARA/zpara_snapshot.para.adt.json'),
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
    expect(descriptorText).not.toContain('Parameter snapshot');
    expect(descriptorText).not.toContain('asx:abap');
    expect(descriptorText).not.toContain('adtcore:');

    const second = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      config,
    });
    expect(ports.buildManifest).toHaveBeenCalledTimes(2);
    expect(ports.loadObject).toHaveBeenCalledTimes(2);
    expect(second.fastPath).toBe('none');
    expect(second.caveats).toEqual(result.caveats);
  });

  it('materializes an owner-resolved LIMU MESS row as one MSAG snapshot with MSAG caveat evidence', async () => {
    const root = await workspace();
    const leafEntry = (messageName: string) => ({
      object: {
        pgmid: 'LIMU',
        type: 'MESS',
        name: messageName,
        packageName: PACKAGE,
      },
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'MSAG',
        name: 'ZMSAG_MESSAGES',
        packageName: PACKAGE,
      },
      component: { id: 'metadata' },
      sourceTransport: TRANSPORT,
      changeKind: 'metadata-snapshot' as const,
      exact: false,
      diagnostic: {
        code: 'METADATA_SNAPSHOT_ACTIVE_HEAD' as const,
        message:
          'The object exposes no immutable source versions; only active head metadata can be materialized as an inexact snapshot.',
      },
    });
    const manifest: TransportSourceManifest = {
      requestedTransports: [TRANSPORT],
      scopeTransports: [TRANSPORT],
      inventory: ['001', '002'].map((suffix) => ({
        pgmid: 'LIMU',
        type: 'MESS',
        name: `ZMSAG_MESSAGES${suffix}`,
        wbtype: 'MSAG',
        objFunc: '',
        sourceTransport: TRANSPORT,
      })),
      inventoryResolutions: ['001', '002'].map((suffix) => ({
        outcome: 'resolved' as const,
        object: {
          pgmid: 'LIMU',
          type: 'MESS',
          name: `ZMSAG_MESSAGES${suffix}`,
        },
        sourceTransport: TRANSPORT,
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'MSAG',
          name: 'ZMSAG_MESSAGES',
        },
      })),
      entries: [leafEntry('ZMSAG_MESSAGES001'), leafEntry('ZMSAG_MESSAGES002')],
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

    // The owner-resolved rows are not dropped by the metadata-snapshot
    // guard: the MSAG owner is loaded and materialized once, and the caveat
    // evidence names the materialized MSAG object rather than the CTS leaf.
    expect(result.skipped).toEqual([]);
    expect(result.caveats).toEqual([
      {
        object: 'MSAG/ZMSAG_MESSAGES',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'MSAG', name: 'ZMSAG_MESSAGES' }),
    );

    const content = await readFile(
      join(root, 'src/zmsag_messages.msag.xml'),
      'utf8',
    );
    expect(content).toContain('LCL_OBJECT_MSAG');
    expect(content).toContain('<ARBGB>ZMSAG_MESSAGES</ARBGB>');

    const descriptorText = await readFile(
      join(root, '.adt/objects/MSAG/zmsag_messages.msag.adt.json'),
      'utf8',
    );
    const descriptor = JSON.parse(descriptorText) as {
      selections: unknown[];
      caveats?: unknown[];
    };
    expect(descriptor.selections).toEqual([]);
    expect(descriptor.caveats).toEqual([
      {
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
  });

  it('materializes direct subtype-proven R3TR ENHO as minimal evidence-bounded abapGit metadata', async () => {
    const root = await workspace();
    const objectName = 'ZE_ENHO_SNAPSHOT';
    const manifest = snapshotManifest([{ type: 'ENHO', name: objectName }]);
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
        object: `ENHO/${objectName}`,
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(1);

    const content = await readFile(
      join(root, 'src/ze_enho_snapshot.enho.xml'),
      'utf8',
    );
    expect(content).toContain('LCL_OBJECT_ENHO');
    expect(content).toContain('<TOOL>BADI_IMPL</TOOL>');
    expect(content).toContain(
      '<SHORTTEXT>Enhancement implementation snapshot</SHORTTEXT>',
    );
    expect(content).not.toMatch(/<IMPL(?:\s|\/|>)/);
    expect(content).not.toMatch(/<FILTER/);
    expect(content).not.toMatch(/<ENHANCEMENTS(?:\s|\/|>)/);
    expect(content).not.toContain('adtcore:');

    const descriptorText = await readFile(
      join(root, '.adt/objects/ENHO/ze_enho_snapshot.enho.adt.json'),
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
    expect(descriptorText).not.toContain('Enhancement implementation snapshot');
    expect(descriptorText).not.toContain('asx:abap');
    expect(descriptorText).not.toContain('adtcore:');

    const second = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      config,
    });
    expect(second.fastPath).toBe('none');
    expect(second.caveats).toEqual(result.caveats);
  });

  it('materializes direct R3TR SICF as evidence-bounded abapGit metadata without .adt payload duplication', async () => {
    const root = await workspace();
    const objectName = 'ZSICF000000000000000000';
    const manifest = snapshotManifest([{ type: 'SICF', name: objectName }]);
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
        object: `SICF/${objectName}`,
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(1);

    const content = await readFile(
      join(root, 'src/zsicf000000000000000000.sicf.xml'),
      'utf8',
    );
    expect(content).toContain('LCL_OBJECT_SICF');
    expect(content).toContain('<URL>/sap/bc/ztest</URL>');
    expect(content).toContain('<ICF_NAME>ZTEST</ICF_NAME>');
    expect(content).toContain('<ICF_PARENT>PARENTGUID</ICF_PARENT>');
    expect(content).toContain('<DESCRIPT>HTTP service snapshot</DESCRIPT>');
    expect(content).toContain('<LANGU>E</LANGU>');
    expect(content).toContain('<ICFHANDLER>ZCL_TEST_HANDLER</ICFHANDLER>');
    expect(content).toContain('<ICFHANDLERORDER>7</ICFHANDLERORDER>');
    expect(content).not.toMatch(/<ICF_AUTH(?:\s|\/|>)/);
    expect(content).not.toMatch(/<SOTS(?:\s|\/|>)/);
    expect(content).not.toMatch(/<SOTS_USE(?:\s|\/|>)/);
    expect(content).not.toContain('adtcore:');

    const descriptorText = await readFile(
      join(root, '.adt/objects/SICF/zsicf000000000000000000.sicf.adt.json'),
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
    expect(descriptorText).not.toContain('HTTP service snapshot');
    expect(descriptorText).not.toContain('asx:abap');
    expect(descriptorText).not.toContain('adtcore:');

    const second = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      config,
    });
    expect(second.fastPath).toBe('none');
    expect(second.caveats).toEqual(result.caveats);
  });

  it('fails SICF base mode closed and reports a precise omission only with partial opt-in', async () => {
    const root = await workspace();
    const objectName = 'ZSICF000000000000000000';
    const manifest = snapshotManifest([{ type: 'SICF', name: objectName }]);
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
        object: `SICF/${objectName}`,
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

  it('fails ENHO base mode closed and reports a precise omission only with partial opt-in', async () => {
    const root = await workspace();
    const objectName = 'ZE_ENHO_SNAPSHOT';
    const manifest = snapshotManifest([{ type: 'ENHO', name: objectName }]);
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
        object: `ENHO/${objectName}`,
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

  it('materializes direct R3TR SUSO as evidence-bounded abapGit metadata without .adt payload duplication', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
      { type: 'SUSO', name: 'ZSUSO_SNAPSHOT' },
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
        object: 'SUSO/ZSUSO_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(1);

    const content = await readFile(
      join(root, 'src/zsuso_snapshot.suso.xml'),
      'utf8',
    );
    expect(content).toContain('LCL_OBJECT_SUSO');
    expect(content).toContain('<OBJCT>ZSUSO_SNAPSHOT</OBJCT>');
    expect(content).toContain('<FIEL1>ACTVT</FIEL1>');
    expect(content).toContain('<FIEL2>OBJECT</FIEL2>');
    expect(content).toContain('<OCLSS>ZCLS</OCLSS>');
    expect(content).toContain('<LANGU>E</LANGU>');
    expect(content).toContain('<TTEXT>Authorization snapshot</TTEXT>');
    expect(content).not.toMatch(/<FBLOCK(?:\s|\/|>)/);
    expect(content).not.toMatch(/<CONVERSION(?:\s|\/|>)/);
    expect(content).not.toContain('adtcore:');

    const descriptorText = await readFile(
      join(root, '.adt/objects/SUSO/zsuso_snapshot.suso.adt.json'),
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
    expect(descriptorText).not.toContain('Authorization snapshot');
    expect(descriptorText).not.toContain('asx:abap');
    expect(descriptorText).not.toContain('adtcore:');

    const second = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      config,
    });
    expect(second.fastPath).toBe('none');
    expect(second.caveats).toEqual(result.caveats);
  });

  it('fails SUSO base mode closed and reports a precise omission only with partial opt-in', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
      { type: 'SUSO', name: 'ZSUSO_SNAPSHOT' },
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
        object: 'SUSO/ZSUSO_SNAPSHOT',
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

  it('fails PARA base mode closed and reports a precise omission only with partial opt-in', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
      { type: 'PARA', name: 'ZPARA_SNAPSHOT' },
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
        object: 'PARA/ZPARA_SNAPSHOT',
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

  it('materializes direct R3TR SUSH with padded and hash keys through abapGit with owned files', async () => {
    const root = await workspace();
    const paddedName = 'ZFM_DEMO_AUTH                 RF';
    const hashName = '00112233445566778899AABBCCDDEEHT';
    const manifest = snapshotManifest([
      { type: 'SUSH', name: paddedName },
      { type: 'SUSH', name: hashName },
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
        object: `SUSH/${hashName}`,
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
      {
        object: `SUSH/${paddedName}`,
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();

    // Classic padded keys escape internal ASCII spaces as %20 in the
    // filename; hash keys stay one clean alphanumeric segment.
    const paddedContent = await readFile(
      join(
        root,
        'src/zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf.sush.xml',
      ),
      'utf8',
    );
    expect(paddedContent).toContain('LCL_OBJECT_SUSH');
    expect(paddedContent).toContain(
      '<DISPLAY_NAME>Demo authorization default</DISPLAY_NAME>',
    );
    expect(paddedContent).toContain('<NAME>ZFM_DEMO_AUTH</NAME>');
    expect(paddedContent).toContain('<OBJECT>S_DEMO_A</OBJECT>');
    expect(paddedContent).toContain('<OKFLAG>X</OKFLAG>');
    expect(paddedContent).toContain('<FIELD>ACTVT</FIELD>');
    expect(paddedContent).toContain('<LOW>01</LOW>');
    expect(paddedContent).not.toContain('adtcore:');

    const paddedDescriptorPath = join(
      root,
      '.adt/objects/SUSH',
      `~${Buffer.from(paddedName, 'utf8').toString('base64url')}.sush.adt.json`,
    );
    const paddedDescriptor = JSON.parse(
      await readFile(paddedDescriptorPath, 'utf8'),
    ) as {
      selections: unknown[];
      caveats?: unknown[];
      ownedFiles: { path: string }[];
    };
    expect(paddedDescriptor.selections).toEqual([]);
    expect(paddedDescriptor.caveats).toEqual([
      {
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(paddedDescriptor.ownedFiles.map((file) => file.path)).toEqual([
      'src/zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf.sush.xml',
    ]);

    const hashContent = await readFile(
      join(root, 'src/00112233445566778899aabbccddeeht.sush.xml'),
      'utf8',
    );
    expect(hashContent).toContain('LCL_OBJECT_SUSH');
    expect(hashContent).toContain('<OBJECT>S_DEMO_A</OBJECT>');

    const hashDescriptor = JSON.parse(
      await readFile(
        join(
          root,
          '.adt/objects/SUSH/00112233445566778899aabbccddeeht.sush.adt.json',
        ),
        'utf8',
      ),
    ) as { ownedFiles: { path: string }[] };
    expect(hashDescriptor.ownedFiles.map((file) => file.path)).toEqual([
      'src/00112233445566778899aabbccddeeht.sush.xml',
    ]);
  });

  it('materializes direct R3TR SRVB and SKTD through abapGit with owned files and clean coverage', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
      { type: 'SRVB', name: 'ZSRVB_SNAPSHOT' },
      { type: 'SKTD', name: 'ZSKTD_SNAPSHOT' },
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
        object: 'SKTD/ZSKTD_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
      {
        object: 'SRVB/ZSRVB_SNAPSHOT',
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();

    const srvbContent = await readFile(
      join(root, 'src/zsrvb_snapshot.srvb.xml'),
      'utf8',
    );
    expect(srvbContent).toContain('LCL_OBJECT_SRVB');
    expect(srvbContent).toContain('<TYPE>odataV4</TYPE>');
    expect(srvbContent).toContain('<VERSION>4</VERSION>');
    expect(srvbContent).toContain('<CATEGORY>ui</CATEGORY>');
    expect(srvbContent).not.toContain('adtcore:');

    const sktdContent = await readFile(
      join(root, 'src/zsktd_snapshot.sktd.xml'),
      'utf8',
    );
    expect(sktdContent).toContain('LCL_OBJECT_SKTD');
    expect(sktdContent).toContain('<MASTER_LANGUAGE>E</MASTER_LANGUAGE>');
    expect(sktdContent).toContain('<RESPONSIBLE>TESTUSER</RESPONSIBLE>');
    expect(sktdContent).toContain(
      '<URI>/sap/bc/adt/oo/classes/zcl_demo_subject</URI>',
    );
    expect(sktdContent).toContain(
      '<DESCRIPTION>Demo subject class</DESCRIPTION>',
    );
    expect(sktdContent).not.toContain('adtcore:');

    // Coverage assessment: both snapshots are inexact but fully owned —
    // every materialized file verifies against its descriptor hash and the
    // only provenance evidence is the explicit METADATA_SNAPSHOT_ACTIVE_HEAD
    // caveat pair, so the assessment completes without omissions.
    const report = createFlowCheckoutReport(result);
    const descriptors = (
      await Promise.all(
        result.descriptors.map(async (descriptorPath) =>
          JSON.parse(await readFile(join(root, descriptorPath), 'utf8')),
        ),
      )
    ).filter((descriptor) => Array.isArray(descriptor.ownedFiles));
    const fileEvidence = new Map<string, string>();
    for (const descriptor of descriptors as {
      ownedFiles: { path: string }[];
    }[]) {
      for (const file of descriptor.ownedFiles) {
        const content = await readFile(join(root, file.path), 'utf8');
        fileEvidence.set(
          file.path,
          createHash('sha256').update(content).digest('hex'),
        );
      }
    }
    const assessment = assessFlowCheckoutCoverage({
      report,
      descriptors,
      fileEvidence,
    });
    // Metadata snapshots are deliberately inexact: every materialized file
    // verifies against its descriptor hash and the only coverage evidence is
    // the explicit METADATA_SNAPSHOT_ACTIVE_HEAD caveat pair — no omissions,
    // no unverified, diverged, or deleted files.
    expect(assessment.status).toBe('partial');
    if (assessment.status === 'partial') {
      expect(assessment.sourceExactness).toBe('inexact');
      expect(assessment.files.unverified).toEqual([]);
      expect(assessment.files.deleted).toEqual([]);
      expect(assessment.files.diverged).toEqual([]);
      expect(assessment.omissions).toEqual([]);
      expect(assessment.caveats?.map((caveat) => caveat.object).sort()).toEqual(
        ['SKTD/ZSKTD_SNAPSHOT', 'SRVB/ZSRVB_SNAPSHOT'],
      );
    }
  });

  it('fails SUSH base mode closed and reports a precise omission only with partial opt-in', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
      { type: 'SUSH', name: 'ZFM_DEMO_AUTH                 RF' },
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
        object: 'SUSH/ZFM_DEMO_AUTH                 RF',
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

  it('materializes direct R3TR SICF with a padded classic CTS key through abapGit with owned files', async () => {
    const root = await workspace();
    const paddedName = 'ZMY_ICF_SVC    005056AABBCCDDEEFF0011223';
    const manifest = snapshotManifest([{ type: 'SICF', name: paddedName }]);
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
        object: `SICF/${paddedName}`,
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();

    // The padded ICF service name escapes internal ASCII spaces as %20 in
    // the filename so it stays one clean repository segment.
    const paddedPath =
      'src/zmy_icf_svc%20%20%20%20005056aabbccddeeff0011223.sicf.xml';
    const paddedContent = await readFile(join(root, paddedPath), 'utf8');
    expect(paddedContent).toContain('LCL_OBJECT_SICF');
    expect(paddedContent).toContain('<ICF_NAME>ZMY_ICF_SVC</ICF_NAME>');
    expect(paddedContent).toContain(
      '<ICF_PARENT>005056AABBCCDDEEFF0011223</ICF_PARENT>',
    );
    expect(paddedContent).toContain('<URL>/sap/bc/zmy_icf_svc</URL>');
    expect(paddedContent).not.toContain('adtcore:');

    const paddedDescriptorPath = join(
      root,
      '.adt/objects/SICF',
      `~${Buffer.from(paddedName, 'utf8').toString('base64url')}.sicf.adt.json`,
    );
    const paddedDescriptor = JSON.parse(
      await readFile(paddedDescriptorPath, 'utf8'),
    ) as {
      selections: unknown[];
      caveats?: unknown[];
      ownedFiles: { path: string }[];
    };
    expect(paddedDescriptor.selections).toEqual([]);
    expect(paddedDescriptor.caveats).toEqual([
      {
        component: 'metadata',
        diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(paddedDescriptor.ownedFiles.map((file) => file.path)).toEqual([
      paddedPath,
    ]);

    const second = await service.checkout({
      root,
      transports: [TRANSPORT],
      mode: 'head',
      config,
    });
    expect(second.fastPath).toBe('none');
    expect(second.caveats).toEqual(result.caveats);
  });

  it('indexes metadata snapshots as explicit omissions rather than materialized state', async () => {
    const root = await workspace();
    const manifest = snapshotManifest([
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

it('materializes direct R3TR TRAN dialog evidence through abapGit with caveats and no fabricated GUI rows', async () => {
  const root = await workspace();
  const manifest = snapshotManifest([{ type: 'TRAN', name: 'ZTRAN_SNAPSHOT' }]);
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
      object: 'TRAN/ZTRAN_SNAPSHOT',
      component: 'metadata',
      diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      sourceTransport: TRANSPORT,
    },
  ]);
  const content = await readFile(
    join(root, 'src/ztran_snapshot.tran.xml'),
    'utf8',
  );
  expect(content).toContain('LCL_OBJECT_TRAN');
  expect(content).toContain('<TCODE>ZTRAN_SNAPSHOT</TCODE>');
  expect(content).toContain('<PGMNA>ZTRAN_PROGRAM</PGMNA>');
  expect(content).toContain('<DYPNO>0100</DYPNO>');
  expect(content).toContain('<TYPE>D</TYPE>');
  expect(content).toContain('<TTEXT>Transaction snapshot</TTEXT>');
  expect(content).not.toContain('S_WEBGUI');
  const descriptor = await readFile(
    join(root, '.adt/objects/TRAN/ztran_snapshot.tran.adt.json'),
    'utf8',
  );
  expect(descriptor).toContain('METADATA_SNAPSHOT_ACTIVE_HEAD');
  expect(descriptor).not.toContain('ZTRAN_PROGRAM');
  expect(descriptor).not.toContain('0100');
  expect(descriptor).not.toContain('Transaction snapshot');
});

it('materializes direct R3TR TRAN parameter transactions through abapGit with TSTCP evidence', async () => {
  const root = await workspace();
  const manifest = snapshotManifest([
    { type: 'TRAN', name: 'ZTRAN_PARAM_SNAPSHOT' },
  ]);
  const ports = {
    ...dependencies(manifest),
    loadObject: vi.fn(async (identity: { type: string; name: string }) => ({
      object: {
        name: identity.name,
        dataSync: {
          name: identity.name,
          type: 'TRAN/T',
          description: 'Parameter transaction snapshot',
          language: 'en',
          masterLanguage: 'en',
          packageRef: { name: PACKAGE },
          transactionType: 'P',
          transactionFamily: 'parameterTransaction',
          parameterTransaction: {
            parentTransactionCode: 'ZTRAN_SNAPSHOT',
            skipInitialScreen: true,
            parameterValues: [
              { name: 'P_SOURCE', value: 'X' },
              { name: 'P_DYNNR' },
            ],
          },
          texts: [{ language: 'en', text: 'Parameter transaction snapshot' }],
        },
      },
      packagePath: [PACKAGE],
      metadataCalls: 1,
    })),
  };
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
      object: 'TRAN/ZTRAN_PARAM_SNAPSHOT',
      component: 'metadata',
      diagnostic: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      sourceTransport: TRANSPORT,
    },
  ]);
  const content = await readFile(
    join(root, 'src/ztran_param_snapshot.tran.xml'),
    'utf8',
  );
  expect(content).toContain('LCL_OBJECT_TRAN');
  expect(content).toContain('<TCODE>ZTRAN_PARAM_SNAPSHOT</TCODE>');
  // abapGit selects the parameter-transaction path from the TSTC-CINFO `02`
  // bitmask discriminator.
  expect(content).toContain('<CINFO>02</CINFO>');
  expect(content).not.toContain('<PGMNA>');
  expect(content).not.toContain('<DYPNO>');
  expect(content).toContain('<TSTCP>');
  expect(content).toContain(
    '<PARAM>/*ZTRAN_SNAPSHOT P_SOURCE=X;P_DYNNR=;</PARAM>',
  );
  const descriptor = await readFile(
    join(root, '.adt/objects/TRAN/ztran_param_snapshot.tran.adt.json'),
    'utf8',
  );
  expect(descriptor).toContain('METADATA_SNAPSHOT_ACTIVE_HEAD');
  expect(descriptor).not.toContain('ZTRAN_SNAPSHOT');
  expect(descriptor).not.toContain('P_SOURCE');
});
