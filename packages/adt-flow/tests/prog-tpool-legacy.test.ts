import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import type { SourceVersionRef } from '@abapify/adt-client';
import { FormatMaterializationError } from '@abapify/adt-plugin';
import {
  createAdtFlowService,
  digest,
  sha256,
  type FlowCheckoutDependencies,
  type FlowObjectIdentity,
} from '../src';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'adt-flow-prog-tpool-'));
  roots.push(value);
  return value;
}

const TRANSPORT = 'DEVK900201';

const legacyConfig = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
} as const;

const affConfig = {
  format: {
    id: 'abapgit',
    options: { folderLogic: 'prefix', format: 'aff' },
  },
} as const;

const formatDigest = digest({
  id: abapgitFormatPlugin.id,
  options: legacyConfig.format.options,
  supportedTypes: [...abapgitFormatPlugin.supportedTypes].sort((left, right) =>
    left.localeCompare(right),
  ),
});

function version(id: string, sourceUri?: string): SourceVersionRef {
  return {
    id,
    ordinal: 0,
    sourceUri: sourceUri ?? `/sap/bc/adt/source/${id}`,
    transports: [TRANSPORT],
  };
}

type ManifestEntry = TransportSourceManifest['entries'][number];

function repsEntry(
  name: string,
  component: 'main',
  options?: { include?: boolean },
): ManifestEntry {
  return {
    object: {
      pgmid: 'LIMU',
      type: 'REPS',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    repositoryObject: {
      pgmid: 'R3TR',
      type: options?.include === true ? 'PROG/I' : 'PROG',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: component },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: version(`${name}-base`),
    head: version(`${name}-head`),
  };
}

function repsDeletedEntry(name: string): ManifestEntry {
  return {
    object: {
      pgmid: 'LIMU',
      type: 'REPS',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    repositoryObject: {
      pgmid: 'R3TR',
      type: 'PROG',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'main' },
    sourceTransport: TRANSPORT,
    changeKind: 'deleted',
    exact: true,
  };
}

function reptEntry(
  name: string,
  component: 'symbols' | 'selections' | 'headings',
  changeKind: 'modified' | 'added' | 'deleted' = 'modified',
): ManifestEntry {
  return {
    object: {
      pgmid: 'LIMU',
      type: 'REPT',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    repositoryObject: {
      pgmid: 'R3TR',
      type: 'PROG/PX',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: component },
    sourceTransport: TRANSPORT,
    changeKind,
    exact: true,
    ...(changeKind === 'added' ? {} : { base: version(`${component}-base`) }),
    ...(changeKind === 'deleted' ? {} : { head: version(`${component}-head`) }),
  };
}

function manifest(
  entries: ManifestEntry[],
  inventoryResolutions?: TransportSourceManifest['inventoryResolutions'],
): TransportSourceManifest {
  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory: [],
    entries,
    ...(inventoryResolutions ? { inventoryResolutions } : {}),
  };
}

const SOURCE_BODIES: Record<string, string> = {
  'ZPROG_SAMPLE-base': 'REPORT zprog_sample.\n',
  'ZPROG_SAMPLE-head': 'REPORT zprog_sample.\n* head change\n',
  'ZPROG_SAMPLE_INC-base': 'INCLUDE zprog_sample_inc.\n',
  'ZPROG_SAMPLE_INC-head': 'INCLUDE zprog_sample_inc.\n* head change\n',
  'symbols-base': '@MaxLength:7\r\n002=Base symbol',
  'symbols-head': '@MaxLength:9\r\n001=Symbol text',
  'selections-base': 'P_FLAG=Base flag',
  'selections-head': 'P_FLAG=Maintained flag',
  'headings-base': 'listHeader=Base header',
  'headings-head': 'listHeader=Sample header\r\ncolumnHeader_1=One',
};

interface ModelOptions {
  description?: string;
}

function dependencies(
  current: () => TransportSourceManifest,
  models: Record<string, ModelOptions>,
): FlowCheckoutDependencies & {
  buildManifest: ReturnType<typeof vi.fn>;
  readSource: ReturnType<typeof vi.fn>;
  loadObject: ReturnType<typeof vi.fn>;
} {
  return {
    format: abapgitFormatPlugin,
    buildManifest: vi.fn(async () => current()),
    readSource: vi.fn(async (selected: SourceVersionRef) => {
      const body = SOURCE_BODIES[selected.id];
      expect(body).toBeDefined();
      return body;
    }),
    loadObject: vi.fn(async (identity: FlowObjectIdentity) => {
      const options = models[identity.name];
      expect(options).toBeDefined();
      return {
        object:
          identity.adtType === 'PROG/I'
            ? {
                name: identity.name,
                kind: 'Include',
                dataSync: { name: identity.name },
              }
            : {
                name: identity.name,
                kind: 'Program',
                isLoaded: true,
                dataSync: {
                  name: identity.name,
                  programType: 'executableProgram',
                  ...options,
                },
              },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
        metadataCalls: 1,
      };
    }),
  };
}

/** Serialized `<PROGDIR>`/`<TPOOL>` values of a `.prog.xml` file. */
async function progXmlValues(
  workspace: string,
  path: string,
): Promise<Record<string, unknown>> {
  const xml = await readFile(join(workspace, path), 'utf8');
  const parsed = abapgitFormatPlugin.getHandler('PROG')?.schema.parse(xml) as {
    abapGit?: { abap?: { values?: Record<string, unknown> } };
  };
  const values = parsed.abapGit?.abap?.values;
  if (values === undefined) {
    throw new Error('Expected abapGit values in the serialized .prog.xml');
  }
  return values;
}

function tpoolOf(
  values: Record<string, unknown>,
): Array<Record<string, string>> {
  const raw = (values['TPOOL'] as { item?: unknown } | undefined)?.item;
  if (raw === undefined) return [];
  if (Array.isArray(raw)) return raw as Array<Record<string, string>>;
  return [raw as Record<string, string>];
}

async function writeDescriptor(
  workspace: string,
  descriptor: unknown,
): Promise<void> {
  await mkdir(join(workspace, '.adt/objects/PROG'), { recursive: true });
  await writeFile(
    join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
    JSON.stringify(descriptor),
  );
}

function presentDescriptor(input: {
  mainSource: string;
  xml: string;
  selections: Array<{
    component: string;
    versionId: string;
    sourceUri: string;
  }>;
}): unknown {
  return {
    schemaVersion: 1,
    formatVersion: 1,
    identity: {
      canonical: 'R3TR/PROG/ZPROG_SAMPLE',
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZPROG_SAMPLE',
    },
    state: 'present',
    packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    selections: input.selections,
    ownedFiles: [
      {
        path: 'src/feature/zprog_sample.prog.abap',
        hash: sha256(input.mainSource),
        role: 'source',
        sourceComponent: 'main',
      },
      {
        path: 'src/feature/zprog_sample.prog.xml',
        hash: sha256(input.xml),
        role: 'metadata',
      },
    ],
    configDigest: digest(legacyConfig),
    formatDigest,
  };
}

const LEGACY_XML_ENVELOPE = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG" serializer_version="v1.0.0">',
  '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
  '<asx:values>',
  '<TPOOL>',
  '<item><ID>R</ID><ENTRY>Old title</ENTRY><LENGTH>9</LENGTH></item>',
  '<item><ID>I</ID><KEY>001</KEY><ENTRY>Old symbol</ENTRY><LENGTH>10</LENGTH></item>',
  '<item><ID>S</ID><KEY>P_KEEP</KEY><ENTRY>Keep me</ENTRY><LENGTH>15</LENGTH></item>',
  '<item><ID>T</ID><ENTRY>Old header</ENTRY><LENGTH>10</LENGTH></item>',
  '</TPOOL>',
  '</asx:values>',
  '</asx:abap>',
  '</abapGit>',
  '',
].join('\n');

const EMPTY_PROGDIR_XML = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG" serializer_version="v1.0.0">',
  '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
  '<asx:values>',
  '<PROGDIR><NAME>ZPROG_SAMPLE</NAME><STATE>A</STATE><SUBC>1</SUBC></PROGDIR>',
  '</asx:values>',
  '</asx:abap>',
  '</abapGit>',
  '',
].join('\n');

/** Owner resolution row for a REPT leaf folding into its program. */
function reptResolution(): TransportSourceManifest['inventoryResolutions'] {
  return [
    {
      outcome: 'resolved',
      object: { pgmid: 'LIMU', type: 'REPT', name: 'ZPROG_SAMPLE' },
      sourceTransport: TRANSPORT,
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name: 'ZPROG_SAMPLE',
      },
    },
  ];
}

/** Ports serving both AFF PROG/PX and folded legacy PROG materialization. */
function modeSwitchingPorts(
  current: () => TransportSourceManifest,
): ReturnType<typeof dependencies> {
  const ports = dependencies(current, {
    ZPROG_SAMPLE: { description: 'Sample program' },
  });
  ports.loadObject.mockImplementation(async (identity: FlowObjectIdentity) => ({
    object:
      identity.type === 'PROG/PX'
        ? { name: identity.name, textLanguage: 'EN' }
        : {
            name: identity.name,
            kind: 'Program',
            isLoaded: true,
            dataSync: {
              name: identity.name,
              programType: 'executableProgram',
              description: 'Sample program',
            },
          },
    packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    metadataCalls: 1,
  }));
  return ports;
}

const AFF_PROPERTIES = [
  'src/feature/zprog_sample.prog.headings.en.properties',
  'src/feature/zprog_sample.prog.selections.en.properties',
  'src/feature/zprog_sample.prog.texts.en.properties',
];

describe('legacy abapgit PROG text-pool checkout', () => {
  it('materializes combined REPS main, include and REPT parts into one PROG group', async () => {
    const workspace = await root();
    const current = manifest(
      [
        repsEntry('ZPROG_SAMPLE_INC', 'main', { include: true }),
        repsEntry('ZPROG_SAMPLE', 'main'),
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      [
        {
          outcome: 'resolved',
          object: { pgmid: 'LIMU', type: 'REPT', name: 'ZPROG_SAMPLE' },
          sourceTransport: TRANSPORT,
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/PX',
            name: 'ZPROG_SAMPLE',
          },
        },
      ],
    );
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Sample program' },
      ZPROG_SAMPLE_INC: {},
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    expect(result.changed).toEqual([
      'src/feature/zprog_sample.prog.abap',
      'src/feature/zprog_sample.prog.xml',
      'src/feature/zprog_sample_inc.prog.abap',
      'src/feature/zprog_sample_inc.prog.xml',
    ]);

    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'H', KEY: '001', ENTRY: 'One', LENGTH: '3' },
      { ID: 'I', KEY: '001', ENTRY: 'Symbol text', LENGTH: '9' },
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Maintained flag', LENGTH: '23' },
      { ID: 'T', ENTRY: 'Sample header', LENGTH: '13' },
    ]);

    const includeValues = await progXmlValues(
      workspace,
      'src/feature/zprog_sample_inc.prog.xml',
    );
    expect(tpoolOf(includeValues)).toEqual([]);

    // The folded REPT owner is reported as the program identity.
    const resolution = result.inventoryResolutions?.find(
      (row) => row.object.type === 'REPT',
    );
    expect(resolution).toMatchObject({
      outcome: 'resolved',
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZPROG_SAMPLE',
      },
    });

    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      identity: { canonical: 'R3TR/PROG/ZPROG_SAMPLE' },
      selections: [
        { component: 'headings', versionId: 'headings-head' },
        { component: 'main', versionId: 'ZPROG_SAMPLE-head' },
        { component: 'selections', versionId: 'selections-head' },
        { component: 'symbols', versionId: 'symbols-head' },
      ],
      ownedFiles: [
        { path: 'src/feature/zprog_sample.prog.abap', sourceComponent: 'main' },
        { path: 'src/feature/zprog_sample.prog.xml', role: 'metadata' },
      ],
    });
    const includeDescriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample_inc.prog.adt.json'),
        'utf8',
      ),
    );
    expect(includeDescriptor).toMatchObject({
      state: 'present',
      identity: { canonical: 'R3TR/PROG/ZPROG_SAMPLE_INC', type: 'PROG' },
    });
  });

  it('preserves the program on a REPT-only checkout without tombstoning it', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const mainSource = 'REPORT zprog_sample.\n';
    const xml = EMPTY_PROGDIR_XML;
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      mainSource,
    );
    await writeFile(join(workspace, 'src/feature/zprog_sample.prog.xml'), xml);
    await writeDescriptor(
      workspace,
      presentDescriptor({
        mainSource,
        xml,
        selections: [
          {
            component: 'main',
            versionId: 'prog-v1',
            sourceUri: '/sap/bc/adt/programs/programs/zprog_sample/source/main',
          },
        ],
      }),
    );
    const current = manifest([
      reptEntry('ZPROG_SAMPLE', 'symbols', 'added'),
      reptEntry('ZPROG_SAMPLE', 'selections', 'added'),
      reptEntry('ZPROG_SAMPLE', 'headings', 'added'),
    ]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Sample program' },
    });
    const service = createAdtFlowService(ports);

    // Base mode: the text pool does not exist yet; the program survives.
    const base = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });
    expect(base.absentObjects).toEqual([]);
    await expect(
      readFile(join(workspace, 'src/feature/zprog_sample.prog.abap'), 'utf8'),
    ).resolves.toBe(mainSource);
    let values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    // The base boundary has no title evidence in the owned .prog.xml, so no
    // report title is invented from the live description.
    expect(tpoolOf(values)).toEqual([]);

    // Head mode: the added text pool materializes into the same .prog.xml.
    const head = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });
    expect(head.skipped).toEqual([]);
    await expect(
      readFile(join(workspace, 'src/feature/zprog_sample.prog.abap'), 'utf8'),
    ).resolves.toBe(mainSource);
    values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'H', KEY: '001', ENTRY: 'One', LENGTH: '3' },
      { ID: 'I', KEY: '001', ENTRY: 'Symbol text', LENGTH: '9' },
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Maintained flag', LENGTH: '23' },
      { ID: 'T', ENTRY: 'Sample header', LENGTH: '13' },
    ]);
    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      selections: [
        { component: 'headings', versionId: 'headings-head' },
        { component: 'main', versionId: 'prog-v1' },
        { component: 'selections', versionId: 'selections-head' },
        { component: 'symbols', versionId: 'symbols-head' },
      ],
      ownedFiles: [
        { path: 'src/feature/zprog_sample.prog.abap' },
        { path: 'src/feature/zprog_sample.prog.xml' },
      ],
    });
  });

  it('preserves existing TPOOL categories on a REPS-only checkout', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const mainSource = 'REPORT zprog_sample.\n* old\n';
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      mainSource,
    );
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.xml'),
      LEGACY_XML_ENVELOPE,
    );
    await writeDescriptor(
      workspace,
      presentDescriptor({
        mainSource,
        xml: LEGACY_XML_ENVELOPE,
        selections: [
          {
            component: 'main',
            versionId: 'prog-v1',
            sourceUri: '/sap/bc/adt/programs/programs/zprog_sample/source/main',
          },
          {
            component: 'symbols',
            versionId: 'sym-v1',
            sourceUri:
              '/sap/bc/adt/textelements/programs/zprog_sample/source/symbols',
          },
        ],
      }),
    );
    const current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Live title' },
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    await expect(
      readFile(join(workspace, 'src/feature/zprog_sample.prog.abap'), 'utf8'),
    ).resolves.toBe('REPORT zprog_sample.\n* head change\n');
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'I', KEY: '001', ENTRY: 'Old symbol', LENGTH: '10' },
      { ID: 'R', ENTRY: 'Live title', LENGTH: '10' },
      { ID: 'S', KEY: 'P_KEEP', ENTRY: 'Keep me', LENGTH: '15' },
      { ID: 'T', ENTRY: 'Old header', LENGTH: '10' },
    ]);
    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      selections: [
        { component: 'main', versionId: 'ZPROG_SAMPLE-head' },
        { component: 'symbols', versionId: 'sym-v1' },
      ],
    });
  });

  it('strips head-added text-pool categories again in base mode', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const mainSource = 'REPORT zprog_sample.\n';
    const xml = EMPTY_PROGDIR_XML;
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      mainSource,
    );
    await writeFile(join(workspace, 'src/feature/zprog_sample.prog.xml'), xml);
    await writeDescriptor(
      workspace,
      presentDescriptor({
        mainSource,
        xml,
        selections: [
          {
            component: 'main',
            versionId: 'prog-v1',
            sourceUri: '/sap/bc/adt/programs/programs/zprog_sample/source/main',
          },
        ],
      }),
    );
    const current = manifest([
      reptEntry('ZPROG_SAMPLE', 'symbols', 'added'),
      reptEntry('ZPROG_SAMPLE', 'selections', 'added'),
      reptEntry('ZPROG_SAMPLE', 'headings', 'added'),
    ]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Sample program' },
    });
    const service = createAdtFlowService(ports);

    // Head: the added text pool materializes into .prog.xml.
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });
    let values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values).map((item) => item['ID'])).toEqual([
      'H',
      'I',
      'R',
      'S',
      'T',
    ]);

    // Base: the parts do not exist at the base boundary; they are stripped
    // again instead of being preserved from the head-state .prog.xml.
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });
    values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
    ]);
    await expect(
      readFile(join(workspace, 'src/feature/zprog_sample.prog.abap'), 'utf8'),
    ).resolves.toBe(mainSource);
  });

  it('materializes historical text pools in base and drops them in head for deletions', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const mainSource = 'REPORT zprog_sample.\n';
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      mainSource,
    );
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.xml'),
      LEGACY_XML_ENVELOPE,
    );
    await writeDescriptor(
      workspace,
      presentDescriptor({
        mainSource,
        xml: LEGACY_XML_ENVELOPE,
        selections: [
          {
            component: 'main',
            versionId: 'prog-v1',
            sourceUri: '/sap/bc/adt/programs/programs/zprog_sample/source/main',
          },
          {
            component: 'symbols',
            versionId: 'sym-v1',
            sourceUri:
              '/sap/bc/adt/textelements/programs/zprog_sample/source/symbols',
          },
          {
            component: 'selections',
            versionId: 'sel-v1',
            sourceUri:
              '/sap/bc/adt/textelements/programs/zprog_sample/source/selections',
          },
          {
            component: 'headings',
            versionId: 'head-v1',
            sourceUri:
              '/sap/bc/adt/textelements/programs/zprog_sample/source/headings',
          },
        ],
      }),
    );
    const current = manifest([
      reptEntry('ZPROG_SAMPLE', 'symbols', 'deleted'),
      reptEntry('ZPROG_SAMPLE', 'selections', 'deleted'),
      reptEntry('ZPROG_SAMPLE', 'headings', 'deleted'),
    ]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Sample program' },
    });
    const service = createAdtFlowService(ports);

    // Base: the deleted parts still existed at the base boundary, so their
    // historical content is materialized from the fetched base versions.
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });
    let values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'I', KEY: '002', ENTRY: 'Base symbol', LENGTH: '7' },
      { ID: 'R', ENTRY: 'Old title', LENGTH: '9' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Base flag', LENGTH: '17' },
      { ID: 'T', ENTRY: 'Base header', LENGTH: '11' },
    ]);

    // Head: the transport deleted every part, so the categories disappear.
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });
    values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
    ]);
    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      selections: [{ component: 'main', versionId: 'prog-v1' }],
    });
  });

  it('preserves pre-existing TPOOL on a REPS-only checkout of an unindexed repo', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      'REPORT zprog_sample.\n* old\n',
    );
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.xml'),
      LEGACY_XML_ENVELOPE,
    );
    const current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Live title' },
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    await expect(
      readFile(join(workspace, 'src/feature/zprog_sample.prog.abap'), 'utf8'),
    ).resolves.toBe('REPORT zprog_sample.\n* head change\n');
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'I', KEY: '001', ENTRY: 'Old symbol', LENGTH: '10' },
      { ID: 'R', ENTRY: 'Live title', LENGTH: '10' },
      { ID: 'S', KEY: 'P_KEEP', ENTRY: 'Keep me', LENGTH: '15' },
      { ID: 'T', ENTRY: 'Old header', LENGTH: '10' },
    ]);
  });

  it('refuses a symlinked .prog.xml instead of following it', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const mainSource = 'REPORT zprog_sample.\n';
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      mainSource,
    );
    const target = join(workspace, 'src/feature/tpool-keeper.txt');
    await writeFile(target, LEGACY_XML_ENVELOPE);
    await symlink(target, join(workspace, 'src/feature/zprog_sample.prog.xml'));
    await writeDescriptor(
      workspace,
      presentDescriptor({
        mainSource,
        xml: LEGACY_XML_ENVELOPE,
        selections: [
          {
            component: 'main',
            versionId: 'prog-v1',
            sourceUri: '/sap/bc/adt/programs/programs/zprog_sample/source/main',
          },
        ],
      }),
    );
    const current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Live title' },
    });

    // The indexed hash check follows the link and passes; the preservation
    // read must still refuse the symlink instead of importing its content.
    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: legacyConfig,
      }),
    ).rejects.toMatchObject({
      name: 'AdtFlowError',
      code: 'path_invalid',
      message: 'Flow cannot preserve a symlinked source path.',
    });
    await expect(readFile(target, 'utf8')).resolves.toBe(LEGACY_XML_ENVELOPE);
  });

  it('re-materializes a folded group when a preserved category must be removed', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const mainSource = 'REPORT zprog_sample.\n';
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      mainSource,
    );
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.xml'),
      LEGACY_XML_ENVELOPE,
    );
    await writeDescriptor(
      workspace,
      presentDescriptor({
        mainSource,
        xml: LEGACY_XML_ENVELOPE,
        selections: [
          {
            component: 'main',
            versionId: 'ZPROG_SAMPLE-head',
            sourceUri: version('ZPROG_SAMPLE-head').sourceUri,
          },
        ],
      }),
    );
    const current = manifest([
      repsEntry('ZPROG_SAMPLE', 'main'),
      reptEntry('ZPROG_SAMPLE', 'symbols', 'deleted'),
    ]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Live title' },
    });

    // The main selection matches the indexed descriptor exactly; indexed
    // reuse must still not replay the XML that still carries the deleted
    // symbols category.
    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'R', ENTRY: 'Live title', LENGTH: '10' },
      { ID: 'S', KEY: 'P_KEEP', ENTRY: 'Keep me', LENGTH: '15' },
      { ID: 'T', ENTRY: 'Old header', LENGTH: '10' },
    ]);
  });

  it('preserves the existing report title in base mode', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const mainSource = 'REPORT zprog_sample.\n';
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.abap'),
      mainSource,
    );
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.xml'),
      LEGACY_XML_ENVELOPE,
    );
    await writeDescriptor(
      workspace,
      presentDescriptor({
        mainSource,
        xml: LEGACY_XML_ENVELOPE,
        selections: [
          {
            component: 'main',
            versionId: 'prog-v1',
            sourceUri: '/sap/bc/adt/programs/programs/zprog_sample/source/main',
          },
        ],
      }),
    );
    const current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Live title' },
    });

    await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });

    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    // The live description belongs to the head state; the base boundary
    // keeps the previously materialized report title.
    expect(tpoolOf(values)).toEqual([
      { ID: 'I', KEY: '001', ENTRY: 'Old symbol', LENGTH: '10' },
      { ID: 'R', ENTRY: 'Old title', LENGTH: '9' },
      { ID: 'S', KEY: 'P_KEEP', ENTRY: 'Keep me', LENGTH: '15' },
      { ID: 'T', ENTRY: 'Old header', LENGTH: '10' },
    ]);
  });

  it('keeps AFF-mode PROG/PX identity and properties output untouched', async () => {
    const workspace = await root();
    const current = manifest(
      [reptEntry('ZPROG_SAMPLE', 'symbols')],
      [
        {
          outcome: 'resolved',
          object: { pgmid: 'LIMU', type: 'REPT', name: 'ZPROG_SAMPLE' },
          sourceTransport: TRANSPORT,
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/PX',
            name: 'ZPROG_SAMPLE',
          },
        },
      ],
    );
    const ports = dependencies(() => current, {
      ZPROG_SAMPLE: { description: 'Ignored in AFF mode' },
    });
    ports.loadObject.mockImplementation(
      async (identity: FlowObjectIdentity) => ({
        object: {
          name: identity.name,
          textLanguage: 'EN',
        },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
        metadataCalls: 1,
      }),
    );

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    expect(result.skipped).toEqual([]);
    expect(result.changed).toEqual([
      'src/feature/zprog_sample.prog.texts.en.properties',
    ]);
    const resolution = result.inventoryResolutions?.find(
      (row) => row.object.type === 'REPT',
    );
    expect(resolution).toMatchObject({
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name: 'ZPROG_SAMPLE',
      },
    });
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      identity: { canonical: 'R3TR/PROG/PX/ZPROG_SAMPLE' },
    });
  });

  it('reconciles an orphaned AFF PROG/PX descriptor into a legacy checkout', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));

    // Seed: the AFF-era checkout owns the .properties family.
    const aff = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });
    expect(aff.changed).toEqual(AFF_PROPERTIES);
    const seeded = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(seeded).toMatchObject({
      state: 'present',
      identity: { canonical: 'R3TR/PROG/PX/ZPROG_SAMPLE' },
    });

    // Switch to legacy abapgit output and materialize the whole program.
    current = manifest(
      [
        repsEntry('ZPROG_SAMPLE', 'main'),
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    expect(result.changed).toEqual([
      '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
      'src/feature/zprog_sample.prog.abap',
      'src/feature/zprog_sample.prog.xml',
    ]);
    expect(result.removed).toEqual(AFF_PROPERTIES);
    // The transport's legacy object set stays R3TR/PROG only: the tombstone
    // persists through the desired plan, not through the transport inventory.
    expect(result.descriptors).toEqual([
      '.adt/objects/PROG/zprog_sample.prog.adt.json',
      '.adt/tr/DEVK900201.json',
    ]);
    const transport = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900201.json'), 'utf8'),
    );
    expect(transport.objects).toEqual([
      '.adt/objects/PROG/zprog_sample.prog.adt.json',
    ]);
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'deleted',
      identity: { canonical: 'R3TR/PROG/PX/ZPROG_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      selections: [],
      ownedFiles: [],
    });
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    }
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'H', KEY: '001', ENTRY: 'One', LENGTH: '3' },
      { ID: 'I', KEY: '001', ENTRY: 'Symbol text', LENGTH: '9' },
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Maintained flag', LENGTH: '23' },
      { ID: 'T', ENTRY: 'Sample header', LENGTH: '13' },
    ]);
  });

  it('fails closed when an orphaned AFF properties file diverged on disk', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // Uncommitted hand edit on the AFF-owned text pool.
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.texts.en.properties'),
      '001=Tampered',
    );

    current = manifest(
      [
        repsEntry('ZPROG_SAMPLE', 'main'),
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    await expect(
      service.checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: legacyConfig,
      }),
    ).rejects.toMatchObject({
      name: 'AdtFlowError',
      code: 'working_tree_diverged',
    });

    // Nothing was applied: the edit and the AFF index survive untouched.
    await expect(
      readFile(
        join(workspace, 'src/feature/zprog_sample.prog.texts.en.properties'),
        'utf8',
      ),
    ).resolves.toBe('001=Tampered');
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({ state: 'present' });
    await expect(
      readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('refuses to reconcile through a symlinked AFF properties file', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // The owned .properties path was replaced by a symlink after checkout.
    await rm(
      join(workspace, 'src/feature/zprog_sample.prog.texts.en.properties'),
    );
    const keeper = join(workspace, 'src/feature/tpool-keeper.txt');
    await writeFile(keeper, '001=Keeper');
    await symlink(
      keeper,
      join(workspace, 'src/feature/zprog_sample.prog.texts.en.properties'),
    );

    current = manifest(
      [
        repsEntry('ZPROG_SAMPLE', 'main'),
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    await expect(
      service.checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: legacyConfig,
      }),
    ).rejects.toMatchObject({
      name: 'AdtFlowError',
      code: 'path_invalid',
      message: 'Flow cannot preserve a symlinked source path.',
    });
    await expect(readFile(keeper, 'utf8')).resolves.toBe('001=Keeper');
  });

  it('keeps the second legacy checkout on the exact-head fast path after reconciliation', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // Checkout #1: the legacy checkout reconciles the orphaned descriptor.
    current = manifest(
      [
        repsEntry('ZPROG_SAMPLE', 'main'),
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });
    const transportAfterReconciliation = await readFile(
      join(workspace, '.adt/tr/DEVK900201.json'),
      'utf8',
    );

    // Checkout #2: everything is indexed; the fast path must engage again
    // instead of treating the reconciled tombstone as a live orphan.
    const repeat = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });
    expect(repeat.fastPath).toBe('exact-head');
    expect(repeat.changed).toEqual([]);
    expect(repeat.removed).toEqual([]);
    expect(repeat.sapCalls).toEqual({ manifest: 0, metadata: 0, source: 0 });
    await expect(
      readFile(join(workspace, '.adt/tr/DEVK900201.json'), 'utf8'),
    ).resolves.toBe(transportAfterReconciliation);
  });

  it('fails closed when an orphaned AFF properties file is missing on disk', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // The recorded AFF ownership no longer matches the working tree.
    await rm(
      join(workspace, 'src/feature/zprog_sample.prog.texts.en.properties'),
    );

    current = manifest(
      [
        repsEntry('ZPROG_SAMPLE', 'main'),
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    await expect(
      service.checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: legacyConfig,
      }),
    ).rejects.toMatchObject({
      name: 'AdtFlowError',
      code: 'working_tree_diverged',
      message: 'An indexed file differs from its recorded content hash.',
    });
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({ state: 'present' });
  });

  it('reconciles the orphaned AFF descriptor on a base-boundary legacy checkout', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // Base boundary: the text pool does not exist yet (added at head) and no
    // R3TR/PROG descriptor exists, but the orphaned AFF residue must still go.
    current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols', 'added'),
        reptEntry('ZPROG_SAMPLE', 'selections', 'added'),
        reptEntry('ZPROG_SAMPLE', 'headings', 'added'),
      ],
      reptResolution(),
    );
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });

    expect(result.removed).toEqual(AFF_PROPERTIES);
    expect(result.changed).toEqual([
      '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
    ]);
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'deleted',
      identity: { canonical: 'R3TR/PROG/PX/ZPROG_SAMPLE' },
      ownedFiles: [],
    });
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    }
    await expect(
      readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps AFF properties on a partial format-unsupported legacy checkout', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const ports = modeSwitchingPorts(() => current);
    const service = createAdtFlowService(ports);
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // Partial legacy checkout whose PROG materialization cannot run: no
    // replacement .prog.xml exists, so the AFF family must not be removed.
    ports.format = {
      ...abapgitFormatPlugin,
      materialize: vi.fn(async () => {
        throw new FormatMaterializationError(
          'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
          'Simulated deterministic format limitation.',
        );
      }),
    };
    current = manifest(
      [
        repsEntry('ZPROG_SAMPLE', 'main'),
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      partial: true,
    });

    expect(result.skipped).toHaveLength(4);
    expect(
      result.skipped.every(
        (row) => row.diagnostic === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
      ),
    ).toBe(true);
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).resolves.toBeDefined();
    }
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      identity: { canonical: 'R3TR/PROG/PX/ZPROG_SAMPLE' },
    });
  });

  it('folds the orphaned AFF text-pool family into a REPS-only legacy checkout', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // REPS-only legacy checkout: no REPT evidence is loaded from SAP, but the
    // hash-validated orphaned AFF family folds into the `.prog.xml` TPOOL and
    // is then reconciled away — no data loss on mixed-mode workspaces.
    current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    // The reconciled orphan's owned family is removed by the same atomic plan.
    expect([...result.removed].sort()).toEqual(AFF_PROPERTIES);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'H', KEY: '001', ENTRY: 'One', LENGTH: '3' },
      { ID: 'I', KEY: '001', ENTRY: 'Symbol text', LENGTH: '9' },
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Maintained flag', LENGTH: '23' },
      { ID: 'T', ENTRY: 'Sample header', LENGTH: '13' },
    ]);
    for (const path of AFF_PROPERTIES) {
      await expect(readFile(join(workspace, path), 'utf8')).rejects.toThrow();
    }
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'deleted',
      identity: { canonical: 'R3TR/PROG/PX/ZPROG_SAMPLE' },
    });

    // The reconciled tombstone no longer blocks the exact-head fast path:
    // the repeat replays the folded .prog.xml without re-touching SAP.
    const repeat = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });
    expect(repeat.fastPath).toBe('exact-head');
    expect(repeat.changed).toEqual([]);
    for (const path of AFF_PROPERTIES) {
      await expect(readFile(join(workspace, path), 'utf8')).rejects.toThrow();
    }
  });

  it('keeps a tampered orphaned AFF family inert instead of folding unverified content', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // A caller edit invalidates the recorded hash: the family can no longer
    // be trusted as the AFF text pool, so it stays an inert recoverable
    // island instead of being folded and deleted.
    await writeFile(
      join(workspace, 'src/feature/zprog_sample.prog.texts.en.properties'),
      '001=Tampered by hand\r\n',
    );
    current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
    ]);
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).resolves.toBeDefined();
    }
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({ state: 'present' });
  });

  it('keeps a multi-language orphaned AFF family inert instead of picking one', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // A second language of the same text-pool part makes the family
    // ambiguous: the legacy TPOOL can carry only one language, so picking
    // one would destroy the other on reconciliation — stay inert instead.
    const extraContent = '@MaxLength:5\r\n001=Deutsches Symbol';
    const extraPath = 'src/feature/zprog_sample.prog.texts.de.properties';
    await writeFile(join(workspace, extraPath), extraContent);
    const descriptorPath = join(
      workspace,
      '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
    );
    const descriptor = JSON.parse(await readFile(descriptorPath, 'utf8'));
    descriptor.ownedFiles.push({
      path: extraPath,
      hash: sha256(extraContent),
      role: 'source',
      sourceComponent: 'symbols',
    });
    await writeFile(descriptorPath, JSON.stringify(descriptor, null, 2));

    current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
    ]);
    for (const path of [...AFF_PROPERTIES, extraPath]) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).resolves.toBeDefined();
    }
    const kept = JSON.parse(await readFile(descriptorPath, 'utf8'));
    expect(kept).toMatchObject({ state: 'present' });
  });

  it('keeps the orphan family inert when the recorded boundary mismatches', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // The AFF family was materialized at the head boundary; a base-boundary
    // legacy checkout must not fold head-era text-pool content into the base
    // .prog.xml — the family stays an inert recoverable island.
    current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });

    expect(result.skipped).toEqual([]);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    // Base-boundary materialization preserves titles instead of stamping the
    // head description, and the fold stayed inert: no TPOOL at all.
    expect(tpoolOf(values)).toEqual([]);
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).resolves.toBeDefined();
    }
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      checkoutMode: 'head',
    });
  });

  it('folds after the AFF checkout refreshes the recorded boundary', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // Re-materializing the family at the base boundary refreshes the
    // descriptor's recorded boundary, so a base-boundary legacy checkout
    // folds the base-era text pool.
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
      mode: 'base',
    });
    current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });

    expect(result.skipped).toEqual([]);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'I', KEY: '002', ENTRY: 'Base symbol', LENGTH: '7' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Base flag', LENGTH: '17' },
      { ID: 'T', ENTRY: 'Base header', LENGTH: '11' },
    ]);
    for (const path of AFF_PROPERTIES) {
      await expect(readFile(join(workspace, path), 'utf8')).rejects.toThrow();
    }
  });

  it('keeps a symlinked orphan family inert instead of failing the checkout', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // Replace the texts family file with a symlink: the fold cannot trust it,
    // stays inert, and the checkout must still succeed.
    const textsPath = join(
      workspace,
      'src/feature/zprog_sample.prog.texts.en.properties',
    );
    await rm(textsPath);
    await symlink('zprog_sample.prog.selections.en.properties', textsPath);
    current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([
      { ID: 'R', ENTRY: 'Sample program', LENGTH: '14' },
    ]);
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).resolves.toBeDefined();
    }
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({ state: 'present' });
  });

  it('does not authorize a fold provenance over retained cross-boundary parts', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // A partial AFF base checkout that selects only the symbols part
    // retains the head-boundary selections and headings files. The
    // descriptor must not claim base provenance for the whole family, or a
    // later legacy base checkout would fold stale head-era content.
    current = manifest([reptEntry('ZPROG_SAMPLE', 'symbols')]);
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
      mode: 'base',
      partial: true,
    });

    current = manifest([repsEntry('ZPROG_SAMPLE', 'main')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
    });

    expect(result.skipped).toEqual([]);
    const values = await progXmlValues(
      workspace,
      'src/feature/zprog_sample.prog.xml',
    );
    expect(tpoolOf(values)).toEqual([]);
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).resolves.toBeDefined();
    }
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor).toMatchObject({ state: 'present' });
    expect(descriptor.checkoutMode).toBeUndefined();
  });

  it('reconciles the orphaned AFF descriptor when the whole program is deleted', async () => {
    const workspace = await root();
    let current = manifest(
      [
        reptEntry('ZPROG_SAMPLE', 'symbols'),
        reptEntry('ZPROG_SAMPLE', 'selections'),
        reptEntry('ZPROG_SAMPLE', 'headings'),
      ],
      reptResolution(),
    );
    const service = createAdtFlowService(modeSwitchingPorts(() => current));
    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
    });

    // Head boundary: the whole program is deleted and the manifest carries
    // no REPT rows — the tombstone still supersedes the orphaned sibling.
    current = manifest([repsDeletedEntry('ZPROG_SAMPLE')]);
    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
    });

    expect(result.skipped).toEqual([]);
    expect(result.removed).toEqual(AFF_PROPERTIES);
    const pxDescriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zprog_sample.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(pxDescriptor).toMatchObject({
      state: 'deleted',
      identity: { canonical: 'R3TR/PROG/PX/ZPROG_SAMPLE' },
      ownedFiles: [],
    });
    const progDescriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zprog_sample.prog.adt.json'),
        'utf8',
      ),
    );
    expect(progDescriptor).toMatchObject({
      state: 'deleted',
      identity: { canonical: 'R3TR/PROG/ZPROG_SAMPLE' },
    });
    for (const path of AFF_PROPERTIES) {
      await expect(
        readFile(join(workspace, path), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOENT' });
    }
  });
});
