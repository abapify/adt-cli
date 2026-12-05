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
});
