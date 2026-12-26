import {
  lstat,
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import type { FlowSkippedObject } from '../src';
import type { SourceVersionRef } from '@abapify/adt-client';
import type { FormatPlugin } from '@abapify/adt-plugin';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import {
  assessFlowCheckoutCoverage,
  createAdtFlowService,
  createFlowCheckoutReport,
  AdtFlowError,
  isFlowManifestSubtypeConflictError,
  objectDescriptorSchema,
  sha256,
  type FlowCheckoutDependencies,
  type FlowObjectIdentity,
} from '../src';
import { applyRepositoryPlan, planRepositoryChanges } from '../src/repository';
import { filterSkippedByApplicationComponent } from '../src/service';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'adt-flow-'));
  roots.push(value);
  return value;
}

function version(
  id: string,
  sourceUri = `/sap/bc/adt/source/${id}`,
): SourceVersionRef {
  return { id, ordinal: 0, sourceUri, transports: [] };
}

function manifest(
  changeKind: 'modified' | 'deleted' | 'added',
  base: SourceVersionRef | undefined,
  head: SourceVersionRef | undefined,
  transport = 'DEVK900001',
): TransportSourceManifest {
  return {
    requestedTransports: [transport],
    scopeTransports: [transport],
    inventory: [
      {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_SAMPLE',
        wbtype: 'CLAS',
        uri: '/sap/bc/adt/oo/classes/zcl_sample',
        objFunc: '',
        sourceTransport: transport,
      },
    ],
    entries: [
      {
        object: {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'ZCL_SAMPLE',
          packageName: 'ZROOT_FEATURE',
        },
        component: { id: 'main' },
        sourceTransport: transport,
        changeKind,
        exact: true,
        ...(base ? { base } : {}),
        ...(head ? { head } : {}),
      },
    ],
  };
}

function unsupportedEntry(
  name = 'PAYHX01',
  sourceTransport = 'DEVK900001',
): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'R3TR',
      type: 'TABD',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'object' },
    sourceTransport,
    changeKind: 'unsupported',
    exact: false,
    diagnostic: {
      code: 'OBJECT_TYPE_UNSUPPORTED',
      message: 'No source-history loader is registered for this object type.',
    },
  };
}

function noteInstructionEntry(
  name = '0001089198',
  sourceTransport = 'DEVK900001',
): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'R3TR',
      type: 'CINS',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'object' },
    sourceTransport,
    changeKind: 'unsupported',
    exact: false,
    diagnostic: {
      code: 'SNOTE_CORRECTION_INSTRUCTION',
      message:
        'The SNOTE correction instruction is not an ABAP repository object: ADT exposes no resource for it and abapGit has no serializer. It travels with its R3TR NOTE object and cannot be materialized from source history.',
    },
  };
}

function unsupportedDiagnosticEntry(): TransportSourceManifest['entries'][number] {
  return {
    ...unsupportedEntry('ZCL_TR_LOAN_CUSTOM_ENTITY FETCH_DATA_LIST'),
    object: {
      pgmid: 'R3TR',
      type: 'METH',
      name: 'ZCL_TR_LOAN_CUSTOM_ENTITY FETCH_DATA_LIST',
      packageName: 'ZROOT_FEATURE',
    },
    changeKind: 'ambiguous',
  };
}

function metadataLoadFailedEntry(
  name = 'PAYHX01',
): TransportSourceManifest['entries'][number] {
  return {
    ...unsupportedEntry(name),
    diagnostic: {
      code: 'OBJECT_METADATA_LOAD_FAILED',
      message: 'SAP ADT rejected repository object metadata retrieval.',
    },
  };
}

const format: FormatPlugin = {
  id: 'abapgit',
  description: 'fixture',
  supportedTypes: ['CLAS'],
  getHandler: () => undefined,
  parseFilename(filename) {
    const match =
      /^(?<name>.+)\.clas(?:\.(?<suffix>[^.]+))?\.(?<extension>abap|xml)$/.exec(
        filename,
      );
    return match?.groups
      ? {
          name: (match.groups['name'] ?? '').toUpperCase(),
          type: 'CLAS',
          extension: match.groups['extension'] ?? '',
        }
      : undefined;
  },
  async materialize(input) {
    expect(this).toBe(format);
    const object = input.object as { name: string };
    const directory = input.packagePath
      .slice(1)
      .map((part, index) => {
        const parent = input.packagePath[index] ?? '';
        const prefix = `${parent}_`;
        return (
          part.startsWith(prefix) ? part.slice(prefix.length) : part
        ).toLowerCase();
      })
      .join('/');
    const prefix = `src/${directory ? `${directory}/` : ''}${object.name.toLowerCase()}.clas`;
    const mainSource = {
      path: `${prefix}.abap`,
      content: input.sources?.['main'] ?? '',
      role: 'source' as const,
      sourceComponent: 'main',
    };
    const componentSources = Object.entries(input.sources ?? {})
      .filter(([component]) => component !== 'main')
      .map(([component, content]) => ({
        path: `${prefix}.${component}.abap`,
        content: content ?? '',
        role: 'source' as const,
        sourceComponent: component,
      }));
    return {
      files: [
        ...componentSources.sort((left, right) =>
          left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
        ),
        mainSource,
        {
          path: `${prefix}.xml`,
          content: `<CLASS NAME="${object.name}"/>\n`,
          role: 'metadata',
        },
      ],
    };
  },
};

function dependencies(
  current: () => TransportSourceManifest,
): FlowCheckoutDependencies & {
  buildManifest: ReturnType<typeof vi.fn>;
  readSource: ReturnType<typeof vi.fn>;
  loadObject: ReturnType<typeof vi.fn>;
} {
  return {
    format,
    buildManifest: vi.fn(async () => current()),
    readSource: vi.fn(
      async (selected: SourceVersionRef) => `source ${selected.id}\n`,
    ),
    loadObject: vi.fn(async () => ({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    })),
  };
}

function progAffFormat(): FormatPlugin {
  return {
    ...format,
    supportedTypes: ['PROG', 'PROG/PX'],
    parseFilename(filename) {
      const textPool =
        /^(?<name>[^.]+)\.prog\.(?<suffix>(?:texts|selections|headings)\.[a-z]{2})\.(?<extension>properties)$/.exec(
          filename,
        );
      if (textPool?.groups) {
        return {
          name: (textPool.groups['name'] ?? '').toUpperCase(),
          type: 'PROG',
          suffix: textPool.groups['suffix'],
          extension: textPool.groups['extension'] ?? '',
        };
      }
      const prog = /^(?<name>[^.]+)\.prog\.(?<extension>abap|xml)$/.exec(
        filename,
      );
      return prog?.groups
        ? {
            name: (prog.groups['name'] ?? '').toUpperCase(),
            type: 'PROG',
            extension: prog.groups['extension'] ?? '',
          }
        : undefined;
    },
    async materialize(input) {
      const objectName = String(
        (input.object as { name?: unknown }).name ?? 'zcross',
      ).toLowerCase();
      if (input.objectType === 'PROG/PX') {
        const sources = input.sources ?? {};
        if (Object.keys(sources).length === 0) {
          throw new Error('PROG/PX requires exact explicit source selections');
        }
        return {
          files: Object.entries(sources)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([component, content]) => ({
              path: `src/feature/${objectName}.prog.${component === 'symbols' ? 'texts' : component}.en.properties`,
              content,
              role: 'source' as const,
              sourceComponent: component,
            })),
        };
      }
      if (input.objectType === 'PROG') {
        return {
          files: [
            {
              path: `src/feature/${objectName}.prog.abap`,
              content: input.sources?.['main'] ?? '',
              role: 'source',
              sourceComponent: 'main',
            },
          ],
        };
      }
      throw new Error(`unexpected object type ${input.objectType}`);
    },
  };
}

function progPxEntry(
  name: string,
  component: string,
  changeKind: 'modified' | 'deleted' = 'modified',
  versionSuffix = 'v1',
): TransportSourceManifest['entries'][number] {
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
    sourceTransport: 'DEVK900001',
    changeKind,
    exact: true,
    base: version(`${component}-base-${versionSuffix}`),
    ...(changeKind === 'deleted'
      ? {}
      : { head: version(`${component}-head-${versionSuffix}`) }),
  };
}

function progPxManifest(
  entries: TransportSourceManifest['entries'],
): TransportSourceManifest {
  return {
    requestedTransports: ['DEVK900001'],
    scopeTransports: ['DEVK900001'],
    inventory: [],
    entries,
  };
}

const config = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
  include: { objectTypes: ['CLAS'] },
};

// The real abapgit plugin serializes PROG/PX text pools only with the AFF
// output option (rept handler fails closed otherwise). Text-pool mechanics
// scenarios below presuppose that supported configuration.
const affTextPoolConfig = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix', format: 'aff' } },
};

describe('transport checkout', () => {
  it('serializes workspace checkout through after-checkout report publication', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);
    let enteredAfterCheckout!: () => void;
    let releaseAfterCheckout!: () => void;
    const afterCheckoutEntered = new Promise<void>((resolve) => {
      enteredAfterCheckout = resolve;
    });
    const holdAfterCheckout = new Promise<void>((resolve) => {
      releaseAfterCheckout = resolve;
    });

    const first = flow.checkout(
      { root: workspace, transports: ['DEVK900001'], config },
      {
        afterCheckout: async () => {
          enteredAfterCheckout();
          await holdAfterCheckout;
        },
      },
    );
    await afterCheckoutEntered;
    const second = flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      verifyInventory: true,
      config,
    });
    await Promise.resolve();

    expect(ports.buildManifest).toHaveBeenCalledTimes(1);
    releaseAfterCheckout();
    await Promise.all([first, second]);
    expect(ports.buildManifest).toHaveBeenCalledTimes(2);
  });

  it('recomputes report inventory instead of trusting an exact-head index', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.inventoryResolutions = current.inventory.map((item) => ({
      outcome: 'resolved',
      object: { pgmid: item.pgmid, type: item.type, name: item.name },
      sourceTransport: item.sourceTransport,
      repositoryObject: { pgmid: item.pgmid, type: item.type, name: item.name },
    }));
    const ports = dependencies(() => current);
    const service = createAdtFlowService(ports);
    await service.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    ports.buildManifest.mockClear();
    const verified = await service.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      verifyInventory: true,
    });
    expect(ports.buildManifest).toHaveBeenCalledTimes(1);
    expect(verified.fastPath).not.toBe('exact-head');
    expect(verified.inventoryResolutions).toEqual(current.inventoryResolutions);
  });

  it('materializes before then head so the workspace contains a real update', async () => {
    const workspace = await root();
    let current = manifest('modified', version('before'), version('after'));
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);

    const base = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      mode: 'base',
      config,
    });
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source before\n');
    await expect(
      readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    expect(base.changed).toEqual([
      'src/feature/zcl_sample.clas.abap',
      'src/feature/zcl_sample.clas.xml',
    ]);

    current = manifest('modified', version('before'), version('after'));
    const head = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source after\n');
    expect(head.changed).toEqual(['src/feature/zcl_sample.clas.abap']);
    expect(head.removed).toEqual([]);
    expect(
      JSON.parse(
        await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
      ),
    ).not.toHaveProperty('fetchedAt');
  });

  it('materializes conditional exact PROG/PX coverage without copying payload into .adt metadata', async () => {
    const workspace = await root();
    // This injected manifest exercises the conditional exact path only; public
    // program evidence available to the change does not itself prove versions links.
    const head = version('text-head');
    const base = version('text-base');
    const current: TransportSourceManifest = {
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      inventory: [],
      entries: [
        {
          object: {
            pgmid: 'LIMU',
            type: 'REPT',
            name: 'ZTEXTPOOL_FLOW',
            packageName: 'ZROOT_FEATURE',
          },
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/PX',
            name: 'ZTEXTPOOL_FLOW',
            packageName: 'ZROOT_FEATURE',
          },
          component: { id: 'symbols' },
          sourceTransport: 'DEVK900001',
          changeKind: 'modified',
          exact: true,
          base,
          head,
        },
      ],
    };
    const textPoolFormat: FormatPlugin = {
      ...format,
      supportedTypes: ['PROG/PX'],
      parseFilename(filename) {
        const match =
          /^(?<name>[^.]+)\.prog\.(?<suffix>texts\.[a-z]{2})\.(?<extension>properties)$/.exec(
            filename,
          );
        return match?.groups
          ? {
              name: (match.groups['name'] ?? '').toUpperCase(),
              type: 'PROG',
              suffix: match.groups['suffix'],
              extension: match.groups['extension'] ?? '',
            }
          : undefined;
      },
      async materialize(input) {
        expect(input.objectType).toBe('PROG/PX');
        return {
          files: [
            {
              path: 'src/feature/ztextpool_flow.prog.texts.en.properties',
              content: input.sources?.['symbols'] ?? '',
              role: 'source',
              sourceComponent: 'symbols',
            },
          ],
        };
      },
    };
    // Pre-existing `.prog` AFF payload is owned through the PROG filename
    // projection even though the internal object identity remains PROG/PX.
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/ztextpool_flow.prog.texts.en.properties'),
      'preexisting unindexed payload\n',
    );
    const ports = {
      ...dependencies(() => current),
      format: textPoolFormat,
      loadObject: vi.fn(async () => ({
        object: { name: 'ZTEXTPOOL_FLOW', textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };
    const payload = '@MaxLength:3\r\n001=flow';
    ports.readSource.mockResolvedValue(payload);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
    });

    expect(result.changed).toEqual([
      'src/feature/ztextpool_flow.prog.texts.en.properties',
    ]);
    expect(result.skipped).toEqual([]);
    expect(
      await readFile(
        join(workspace, 'src/feature/ztextpool_flow.prog.texts.en.properties'),
        'utf8',
      ),
    ).toBe(payload);
    const descriptorPath =
      '.adt/objects/PROG%2FPX/ztextpool_flow.prog%2fpx.adt.json';
    const descriptor: unknown = JSON.parse(
      await readFile(join(workspace, descriptorPath), 'utf8'),
    );
    expect(descriptor).toMatchObject({
      state: 'present',
      identity: {
        canonical: 'R3TR/PROG/PX/ZTEXTPOOL_FLOW',
        type: 'PROG/PX',
      },
      selections: [
        {
          component: 'symbols',
          versionId: 'text-head',
          sourceUri: head.sourceUri,
        },
      ],
      ownedFiles: [
        expect.objectContaining({
          path: 'src/feature/ztextpool_flow.prog.texts.en.properties',
          role: 'source',
          sourceComponent: 'symbols',
        }),
      ],
    });
    expect(JSON.stringify(descriptor)).not.toContain('source text-head');
    expect(JSON.stringify(descriptor)).not.toContain(payload);
  });

  it('preserves unselected owned PROG/PX text-pool files and selections', async () => {
    const workspace = await root();
    const name = 'ZTEXTPOOL_KEEP';
    let current = progPxManifest([
      progPxEntry(name, 'headings'),
      progPxEntry(name, 'selections'),
      progPxEntry(name, 'symbols'),
    ]);
    const ports = {
      ...dependencies(() => current),
      format: progAffFormat(),
      loadObject: vi.fn(async () => ({
        object: { name, textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };
    const flow = createAdtFlowService(ports);

    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
      partial: true,
    });
    const selectionsPath =
      'src/feature/ztextpool_keep.prog.selections.en.properties';
    const headingsPath =
      'src/feature/ztextpool_keep.prog.headings.en.properties';
    const oldSelections = await readFile(
      join(workspace, selectionsPath),
      'utf8',
    );
    const oldHeadings = await readFile(join(workspace, headingsPath), 'utf8');

    current = progPxManifest([progPxEntry(name, 'symbols', 'modified', 'v2')]);
    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
      partial: true,
    });

    expect(result.removed).toEqual([]);
    expect(await readFile(join(workspace, selectionsPath), 'utf8')).toBe(
      oldSelections,
    );
    expect(await readFile(join(workspace, headingsPath), 'utf8')).toBe(
      oldHeadings,
    );
    const descriptorPath =
      '.adt/objects/PROG%2FPX/ztextpool_keep.prog%2fpx.adt.json';
    const descriptor = JSON.parse(
      await readFile(join(workspace, descriptorPath), 'utf8'),
    );
    expect(descriptor.selections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          component: 'symbols',
          versionId: 'symbols-head-v2',
        }),
        expect.objectContaining({
          component: 'selections',
          versionId: 'selections-head-v1',
        }),
        expect.objectContaining({
          component: 'headings',
          versionId: 'headings-head-v1',
        }),
      ]),
    );
    expect(descriptor.selections).toHaveLength(3);
  });

  it('removes only PROG/PX text-pool files explicitly deleted by transport evidence', async () => {
    const workspace = await root();
    const name = 'ZTEXTPOOL_DELETE';
    let current = progPxManifest([
      progPxEntry(name, 'headings'),
      progPxEntry(name, 'symbols'),
    ]);
    const ports = {
      ...dependencies(() => current),
      format: progAffFormat(),
      loadObject: vi.fn(async () => ({
        object: { name, textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
      partial: true,
    });

    current = progPxManifest([
      progPxEntry(name, 'headings', 'deleted', 'v2'),
      progPxEntry(name, 'symbols', 'modified', 'v2'),
    ]);
    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
      partial: true,
    });

    expect(result.removed).toEqual([
      'src/feature/ztextpool_delete.prog.headings.en.properties',
    ]);
    await expect(
      readFile(
        join(
          workspace,
          'src/feature/ztextpool_delete.prog.headings.en.properties',
        ),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(
      readFile(
        join(
          workspace,
          'src/feature/ztextpool_delete.prog.texts.en.properties',
        ),
        'utf8',
      ),
    ).resolves.toContain('symbols-head-v2');
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/ztextpool_delete.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor.selections).toEqual([
      expect.objectContaining({
        component: 'symbols',
        versionId: 'symbols-head-v2',
      }),
    ]);
    expect(
      descriptor.ownedFiles.map((file: { path: string }) => file.path),
    ).toEqual(['src/feature/ztextpool_delete.prog.texts.en.properties']);
  });

  it('preserves non-deleted PROG/PX parts when the transport deletes only one part', async () => {
    const workspace = await root();
    const name = 'ZTEXTPOOL_PART_DELETE';
    let current = progPxManifest([
      progPxEntry(name, 'headings'),
      progPxEntry(name, 'selections'),
      progPxEntry(name, 'symbols'),
    ]);
    const ports = {
      ...dependencies(() => current),
      format: abapgitFormatPlugin,
      loadObject: vi.fn(async () => ({
        object: { name, textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };
    const flow = createAdtFlowService(ports);
    const affConfig = {
      ...config,
      format: {
        ...config.format,
        options: { ...config.format.options, format: 'aff' as const },
      },
    };
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affConfig,
      partial: true,
    });
    const selectionsPath =
      'src/feature/ztextpool_part_delete.prog.selections.en.properties';
    const symbolsPath =
      'src/feature/ztextpool_part_delete.prog.texts.en.properties';
    const oldSelections = await readFile(
      join(workspace, selectionsPath),
      'utf8',
    );
    const oldSymbols = await readFile(join(workspace, symbolsPath), 'utf8');

    current = progPxManifest([progPxEntry(name, 'headings', 'deleted', 'v2')]);
    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affConfig,
      partial: true,
    });

    expect(result.removed).toEqual([
      'src/feature/ztextpool_part_delete.prog.headings.en.properties',
    ]);
    expect(await readFile(join(workspace, selectionsPath), 'utf8')).toBe(
      oldSelections,
    );
    expect(await readFile(join(workspace, symbolsPath), 'utf8')).toBe(
      oldSymbols,
    );
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/ztextpool_part_delete.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(descriptor.state).toBe('present');
    expect(descriptor.selections).toEqual([
      expect.objectContaining({
        component: 'selections',
        versionId: 'selections-head-v1',
      }),
      expect.objectContaining({
        component: 'symbols',
        versionId: 'symbols-head-v1',
      }),
    ]);
    expect(
      descriptor.ownedFiles.map((file: { path: string }) => file.path),
    ).toEqual([selectionsPath, symbolsPath]);
    const transportDescriptor = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    );
    expect(transportDescriptor.componentDeletions).toEqual([
      {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name,
        component: 'headings',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('records only the explicit PROG/PX component for a fresh deletion with no local object', async () => {
    const workspace = await root();
    const name = 'ZTEXTPOOL_FRESH_DELETE';
    const current = progPxManifest([
      progPxEntry(name, 'headings', 'deleted', 'v2'),
    ]);
    const ports = {
      ...dependencies(() => current),
      format: progAffFormat(),
      loadObject: vi.fn(async () => ({
        object: { name, textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
      partial: true,
    });

    expect(result.removed).toEqual([]);
    expect(result.changed).toEqual([]);
    await expect(
      readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/ztextpool_fresh_delete.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    const transportDescriptor = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    );
    expect(transportDescriptor.componentDeletions).toEqual([
      {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name,
        component: 'headings',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('filters deduplicates and sorts component deletions across scoped transports', async () => {
    const workspace = await root();
    const name = 'ZTEXTPOOL_MIXED';
    const deletion = (
      component: string,
      sourceTransport: string,
    ): TransportSourceManifest['entries'][number] => ({
      ...progPxEntry(name, component, 'deleted', 'v2'),
      sourceTransport,
    });
    const modifiedOther = {
      ...progPxEntry('ZTEXTPOOL_OTHER', 'texts', 'modified', 'v2'),
      sourceTransport: 'DEVK900001',
    };
    const inexactDeletion = {
      ...progPxEntry('ZTEXTPOOL_INEXACT', 'headings', 'deleted', 'v2'),
      exact: false,
    };
    const current = {
      ...progPxManifest([
        deletion('selections', 'DEVK900002'),
        deletion('symbols', 'DEVK900001'),
        deletion('headings', 'DEVK900001'),
        deletion('headings', 'DEVK900001'),
        modifiedOther,
        inexactDeletion,
      ]),
      requestedTransports: ['DEVK900001', 'DEVK900002'],
      scopeTransports: ['DEVK900001', 'DEVK900002'],
    };
    const ports = {
      ...dependencies(() => current),
      format: progAffFormat(),
      loadObject: vi.fn(async (object) => ({
        object: { name: object.name, textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };

    await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001', 'DEVK900002'],
      config: affTextPoolConfig,
      partial: true,
    });

    const first = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    );
    expect(first.componentDeletions).toEqual([
      {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name,
        component: 'headings',
        sourceTransport: 'DEVK900001',
      },
      {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name,
        component: 'symbols',
        sourceTransport: 'DEVK900001',
      },
    ]);
    const second = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900002.json'), 'utf8'),
    );
    expect(second.componentDeletions).toEqual([
      {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name,
        component: 'selections',
        sourceTransport: 'DEVK900002',
      },
    ]);
  });

  it('never invents a present PROG/PX descriptor for component-only absence without an index', async () => {
    // Regression for the no-invented-package policy: component-only absence
    // with no indexed present descriptor must neither write a present
    // descriptor with an empty packagePath nor tombstone the object on
    // partial evidence. Matching pre-existing tree files stay untouched.
    const workspace = await root();
    const name = 'ZTEXTPOOL_NOINDEX';
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const textsPath = 'src/feature/ztextpool_noindex.prog.texts.en.properties';
    const selectionsPath =
      'src/feature/ztextpool_noindex.prog.selections.en.properties';
    await writeFile(join(workspace, textsPath), 'user-authored texts\n');
    await writeFile(join(workspace, selectionsPath), 'user-authored sel\n');
    const current = progPxManifest([
      progPxEntry(name, 'headings', 'deleted', 'v2'),
    ]);
    const ports = {
      ...dependencies(() => current),
      format: progAffFormat(),
      loadObject: vi.fn(async () => ({
        object: { name, textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
      partial: true,
    });

    // Component-scoped deletions are not whole-object evidence: nothing is
    // removed, nothing is written, and no descriptor is invented.
    expect(result.removed).toEqual([]);
    expect(result.changed).toEqual([]);
    expect(await readFile(join(workspace, textsPath), 'utf8')).toBe(
      'user-authored texts\n',
    );
    expect(await readFile(join(workspace, selectionsPath), 'utf8')).toBe(
      'user-authored sel\n',
    );
    await expect(
      readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/ztextpool_noindex.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    const transportDescriptor = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    );
    expect(transportDescriptor.componentDeletions).toEqual([
      {
        pgmid: 'R3TR',
        type: 'PROG/PX',
        name,
        component: 'headings',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('does not let a fresh PROG/PX checkout claim or delete ordinary PROG sources', async () => {
    const workspace = await root();
    const name = 'ZCROSS_FAMILY';
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zcross_family.prog.abap'),
      'REPORT zcross_family.\n',
    );
    const current = progPxManifest([progPxEntry(name, 'symbols')]);
    const ports = {
      ...dependencies(() => current),
      format: progAffFormat(),
      loadObject: vi.fn(async () => ({
        object: { name, textLanguage: 'EN' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: affTextPoolConfig,
      partial: true,
    });

    expect(result.removed).toEqual([]);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcross_family.prog.abap'),
        'utf8',
      ),
    ).toBe('REPORT zcross_family.\n');
    const descriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zcross_family.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(
      descriptor.ownedFiles.map((file: { path: string }) => file.path),
    ).toEqual(['src/feature/zcross_family.prog.texts.en.properties']);
  });

  it('does not let a fresh ordinary PROG checkout claim or delete PROG/PX text-pool files', async () => {
    const workspace = await root();
    const name = 'ZCROSS_PROGRAM';
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zcross_program.prog.texts.en.properties'),
      'textpool=keep\n',
    );
    const current: TransportSourceManifest = {
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      inventory: [],
      entries: [
        {
          object: {
            pgmid: 'R3TR',
            type: 'PROG',
            name,
            packageName: 'ZROOT_FEATURE',
          },
          component: { id: 'main' },
          sourceTransport: 'DEVK900001',
          changeKind: 'modified',
          exact: true,
          base: version('prog-base'),
          head: version('prog-head'),
        },
      ],
    };
    const ports = {
      ...dependencies(() => current),
      format: progAffFormat(),
      loadObject: vi.fn(async () => ({
        object: { name },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      })),
    };

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });

    expect(result.removed).toEqual([]);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcross_program.prog.texts.en.properties'),
        'utf8',
      ),
    ).toBe('textpool=keep\n');
    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zcross_program.prog.adt.json'),
        'utf8',
      ),
    );
    expect(
      descriptor.ownedFiles.map((file: { path: string }) => file.path),
    ).toEqual(['src/feature/zcross_program.prog.abap']);
  });

  it('fails closed when a PROG/PX row carries impossible derived provenance', async () => {
    const workspace = await root();
    const current: TransportSourceManifest = {
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      inventory: [],
      entries: [
        {
          object: {
            pgmid: 'LIMU',
            type: 'REPT',
            name: 'ZTEXTPOOL_DERIVED',
            packageName: 'ZROOT_FEATURE',
          },
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/PX',
            name: 'ZTEXTPOOL_DERIVED',
            packageName: 'ZROOT_FEATURE',
          },
          component: { id: 'symbols' },
          sourceTransport: 'DEVK900001',
          changeKind: 'modified',
          exact: true,
          base: version('text-base'),
          head: version('text-head'),
          diagnostic: {
            code: 'SOURCE_COMPONENT_SCOPE_DERIVED',
            message:
              'A cross-component derived boundary is not valid for PROG/PX.',
          },
        },
      ],
    };
    const ports = dependencies(() => current);

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
        partial: true,
      }),
    ).rejects.toMatchObject({
      code: 'manifest_inexact',
      details: expect.objectContaining({
        component: 'symbols',
        diagnostic: 'SOURCE_COMPONENT_SCOPE_DERIVED',
      }),
    });
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
  });

  it('keeps an unproven PROG/PX row as a typed partial gap without writing payload', async () => {
    const workspace = await root();
    const current: TransportSourceManifest = {
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      inventory: [],
      entries: [
        {
          object: {
            pgmid: 'LIMU',
            type: 'REPT',
            name: 'ZTEXTPOOL_GAP',
            packageName: 'ZROOT_FEATURE',
          },
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/PX',
            name: 'ZTEXTPOOL_GAP',
            packageName: 'ZROOT_FEATURE',
          },
          component: { id: 'symbols' },
          sourceTransport: 'DEVK900001',
          changeKind: 'unsupported',
          exact: false,
          diagnostic: {
            code: 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE',
            message: 'The source component has no exact versions relation.',
          },
        },
      ],
    };
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });

    expect(result.changed).toEqual([]);
    expect(result.skipped).toEqual([
      expect.objectContaining({
        object: 'REPT/ZTEXTPOOL_GAP',
        component: 'symbols',
        diagnostic: 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE',
      }),
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
    await expect(
      readFile(
        join(workspace, 'src/feature/ztextpool_gap.prog.texts.en.properties'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('repeats an exact released head with zero SAP calls and zero writes', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    ports.buildManifest.mockClear();
    ports.readSource.mockClear();
    ports.loadObject.mockClear();

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.fastPath).toBe('exact-head');
    expect(result.changed).toEqual([]);
    expect(result.sapCalls).toEqual({ manifest: 0, metadata: 0, source: 0 });
    expect(ports.buildManifest).not.toHaveBeenCalled();
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
  });

  it('expands a managed transport descriptor for a cumulative task scope', async () => {
    const workspace = await root();
    let current = manifest(
      'added',
      undefined,
      version('task-one'),
      'DEVK900001',
    );
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    current = {
      ...manifest('added', undefined, version('task-two'), 'DEVK900002'),
      requestedTransports: ['DEVK900001', 'DEVK900002'],
      scopeTransports: ['DEVK900001', 'DEVK900002'],
    };

    await expect(
      flow.checkout({
        root: workspace,
        transports: ['DEVK900001', 'DEVK900002'],
        config,
      }),
    ).resolves.toMatchObject({
      requestedTransports: ['DEVK900001', 'DEVK900002'],
    });
    for (const transport of ['DEVK900001', 'DEVK900002']) {
      expect(
        JSON.parse(
          await readFile(join(workspace, `.adt/tr/${transport}.json`), 'utf8'),
        ).requestedTransports,
      ).toEqual(['DEVK900001', 'DEVK900002']);
    }
  });

  it('persists a complete CTS inventory in one descriptor per request and task', async () => {
    const workspace = await root();
    const current = manifest(
      'modified',
      version('before'),
      version('after'),
      'DEVK900002',
    );
    current.scopeTransports = ['DEVK900001', 'DEVK900002'];
    current.inventory.push({
      pgmid: 'LIMU',
      type: 'ZZZZ',
      name: 'ZUNSUPPORTED',
      wbtype: 'ZZZZ',
      uri: '/sap/bc/adt/repository/informationsystem/objectproperties/values',
      objFunc: '',
      sourceTransport: 'DEVK900002',
    });
    current.entries.push(unsupportedEntry('ZUNSUPPORTED', 'DEVK900002'));

    await createAdtFlowService(dependencies(() => current)).checkout({
      root: workspace,
      transports: ['DEVK900002'],
      config,
    });

    const parent = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    );
    const task = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900002.json'), 'utf8'),
    );
    expect(parent.inventory).toEqual([]);
    expect(task.inventory).toEqual([
      expect.objectContaining({
        type: 'CLAS',
        name: 'ZCL_SAMPLE',
        sourceTransport: 'DEVK900002',
      }),
      expect.objectContaining({
        type: 'ZZZZ',
        name: 'ZUNSUPPORTED',
        sourceTransport: 'DEVK900002',
      }),
    ]);
  });

  it('rejects the exact-head fast path when a scoped descriptor is missing', async () => {
    const workspace = await root();
    const current = manifest(
      'added',
      undefined,
      version('task-two'),
      'DEVK900002',
    );
    current.scopeTransports = ['DEVK900001', 'DEVK900002'];
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      config,
    });
    await rm(join(workspace, '.adt/tr/DEVK900001.json'));
    ports.buildManifest.mockClear();

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      config,
    });

    expect(result.fastPath).not.toBe('exact-head');
    expect(ports.buildManifest).toHaveBeenCalledOnce();
    await expect(
      readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    ).resolves.toContain('DEVK900001');
  });

  it('rewrites pre-component-audit transport descriptors instead of reusing exact-head cache', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    const descriptorPath = join(workspace, '.adt/tr/DEVK900001.json');
    const legacyDescriptor = JSON.parse(await readFile(descriptorPath, 'utf8'));
    delete legacyDescriptor.componentDeletions;
    await writeFile(descriptorPath, JSON.stringify(legacyDescriptor));
    ports.buildManifest.mockClear();

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.fastPath).not.toBe('exact-head');
    expect(ports.buildManifest).toHaveBeenCalledOnce();
    const rewritten = JSON.parse(await readFile(descriptorPath, 'utf8'));
    expect(rewritten.componentDeletions).toEqual([]);
    expect(rewritten.subtypeConflictAudit).toBe(true);
  });

  it('does not reuse pre-subtype-audit exact-head cache when the manifest now carries a conflict', async () => {
    const workspace = await root();
    let current = manifest('modified', version('before'), version('after'));
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    const descriptorPath = join(workspace, '.adt/tr/DEVK900001.json');
    const legacyDescriptor = JSON.parse(await readFile(descriptorPath, 'utf8'));
    delete legacyDescriptor.subtypeConflictAudit;
    await writeFile(descriptorPath, JSON.stringify(legacyDescriptor));
    ports.buildManifest.mockClear();

    const entry = current.entries[0]!;
    current = {
      ...current,
      entries: [
        {
          ...entry,
          changeKind: 'ambiguous' as const,
          exact: false,
          diagnostic: {
            code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT' as const,
            message:
              'Transport evidence resolves one repository object to conflicting explicit subtypes.',
            details: {
              object: 'R3TR/PROG/ZDEMO_INCL_01',
              subtypes: ['PROG/I', 'PROG/P'] as const,
            },
          },
        },
      ],
    };

    const failure = await flow
      .checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
      })
      .catch((error: unknown) => error);

    if (!isFlowManifestSubtypeConflictError(failure)) {
      throw new Error('Expected a public manifest subtype-conflict error.');
    }
    expect(ports.buildManifest).toHaveBeenCalledOnce();
  });

  it('updates every scoped descriptor during a repeated task-only checkout', async () => {
    const workspace = await root();
    let current = manifest(
      'added',
      undefined,
      version('task-two'),
      'DEVK900002',
    );
    current.scopeTransports = ['DEVK900001', 'DEVK900002'];
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      config,
    });

    current = {
      ...current,
      entries: [
        {
          ...current.entries[0]!,
          head: version('task-two-updated'),
        },
      ],
    };
    const taskDescriptorPath = join(workspace, '.adt/tr/DEVK900002.json');
    const taskDescriptor = JSON.parse(
      await readFile(taskDescriptorPath, 'utf8'),
    );
    taskDescriptor.configDigest = '0'.repeat(64);
    await writeFile(taskDescriptorPath, JSON.stringify(taskDescriptor));

    await expect(
      flow.checkout({
        root: workspace,
        transports: ['DEVK900002'],
        config,
      }),
    ).resolves.toMatchObject({ fastPath: 'none' });
    for (const transport of ['DEVK900001', 'DEVK900002']) {
      await expect(
        readFile(join(workspace, `.adt/tr/${transport}.json`), 'utf8'),
      ).resolves.toContain('DEVK900002');
    }
  });

  it('does not overwrite an unrecognized file at a transport descriptor path', async () => {
    const workspace = await root();
    await mkdir(join(workspace, '.adt/tr'), { recursive: true });
    const descriptorPath = join(workspace, '.adt/tr/DEVK900001.json');
    await writeFile(descriptorPath, 'user content\n');
    const flow = createAdtFlowService(
      dependencies(() => manifest('added', undefined, version('task-one'))),
    );

    await expect(
      flow.checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
      }),
    ).rejects.toMatchObject({
      code: 'configuration_invalid',
      details: { path: '.adt/tr/DEVK900001.json' },
    });
    expect(await readFile(descriptorPath, 'utf8')).toBe('user content\n');
  });

  it('reuses an indexed component as the base of the next transport', async () => {
    const workspace = await root();
    let current = manifest(
      'modified',
      version('initial'),
      version('indexed'),
      'DEVK900001',
    );
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    ports.readSource.mockClear();
    current = manifest(
      'modified',
      version('indexed'),
      version('next'),
      'DEVK900002',
    );

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      mode: 'base',
      config,
    });

    expect(result.fastPath).toBe('indexed-components');
    expect(result.sapCalls).toEqual({ manifest: 1, metadata: 0, source: 0 });
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source indexed\n');
  });

  it('re-reads an indexed active 00000 head instead of reusing it', async () => {
    const workspace = await root();
    let current = manifest(
      'modified',
      version('before'),
      version('00000'),
      'DEVK900001',
    );
    const ports = dependencies(() => current);
    let liveSource = 'source first\n';
    ports.readSource.mockImplementation(async () => liveSource);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    ports.readSource.mockClear();
    ports.loadObject.mockClear();
    liveSource = 'source second\n';
    current = manifest(
      'modified',
      version('before'),
      version('00000'),
      'DEVK900002',
    );

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      config,
    });

    expect(result.fastPath).toBe('none');
    expect(result.sapCalls).toEqual({ manifest: 1, metadata: 1, source: 1 });
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(result.changed).toEqual(['src/feature/zcl_sample.clas.abap']);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source second\n');
  });

  it('does not repeat an active 00000 head through the exact-head fast path', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('00000')),
    );
    let liveSource = 'source first\n';
    ports.readSource.mockImplementation(async () => liveSource);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    const unchanged = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    expect(unchanged.fastPath).toBe('none');
    expect(unchanged.changed).toEqual([]);

    liveSource = 'source second\n';
    const changed = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    expect(changed.fastPath).toBe('none');
    expect(changed.changed).toEqual(['src/feature/zcl_sample.clas.abap']);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source second\n');
  });

  it('preserves an indexed object as the base of a later parent-attributed task', async () => {
    const workspace = await root();
    let current = manifest(
      'added',
      undefined,
      version('task-one'),
      'DEVK900001',
    );
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    ports.readSource.mockClear();
    ports.loadObject.mockClear();
    current = manifest('added', undefined, version('task-two'), 'DEVK900002');

    const base = await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      mode: 'base',
      config,
    });

    expect(base.fastPath).toBe('indexed-components');
    expect(base.changed).toEqual([]);
    expect(base.removed).toEqual([]);
    expect(base.absentObjects).toEqual([]);
    expect(base.sapCalls).toEqual({ manifest: 1, metadata: 0, source: 0 });
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source task-one\n');

    const head = await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      config,
    });

    expect(head.changed).toEqual(['src/feature/zcl_sample.clas.abap']);
    expect(head.removed).toEqual([]);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source task-two\n');
  });

  it('keeps an unindexed recognizable object as an added boundary base', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'repository base\n',
    );
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.xml'),
      '<CLASS NAME="ZCL_SAMPLE"/>\n',
    );
    const ports = dependencies(() =>
      manifest('added', undefined, version('task-head')),
    );
    const flow = createAdtFlowService(ports);

    const base = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      mode: 'base',
      config,
    });

    expect(base.changed).toEqual([]);
    expect(base.removed).toEqual([]);
    expect(base.absentObjects).toEqual([]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('repository base\n');
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.xml'),
        'utf8',
      ),
    ).toBe('<CLASS NAME="ZCL_SAMPLE"/>\n');
    await expect(
      readFile(
        join(workspace, '.adt/objects/CLAS/zcl_sample.clas.adt.json'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    expect(base.absentObjects).toEqual([]);

    const head = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(head.changed).toEqual(['src/feature/zcl_sample.clas.abap']);
    expect(head.removed).toEqual([]);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source task-head\n');
  });

  it('reports an exact added object absent when base checkout has no retained files', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('added', undefined, version('task-head')),
    );
    const base = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      mode: 'base',
      config,
    });

    expect(base.absentObjects).toEqual(['R3TR/CLAS/ZCL_SAMPLE']);
  });

  it('does not report filtered application-component objects as absent', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('added', undefined, version('task-head')),
    );
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      applicationComponent: 'ZOTHER',
    });
    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      mode: 'base',
      config: {
        ...config,
        include: { objectTypes: ['CLAS'], applicationComponents: ['ZAPP'] },
      },
    });

    expect(result.absentObjects).toEqual([]);
  });

  it('does not report package-filtered objects as absent', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('added', undefined, version('task-head')),
    );
    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      mode: 'base',
      config: {
        ...config,
        include: { objectTypes: ['CLAS'], packages: ['ZOTHER'] },
      },
    });

    expect(result.absentObjects).toEqual([]);
  });

  it('shows a first-observed deletion even when no descriptor exists', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'old source\n',
    );
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.xml'),
      '<CLASS/>\n',
    );
    const ports = dependencies(() =>
      manifest('deleted', version('before'), undefined),
    );

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.removed).toEqual([
      'src/feature/zcl_sample.clas.abap',
      'src/feature/zcl_sample.clas.xml',
    ]);
    expect(ports.loadObject).not.toHaveBeenCalled();
    expect(
      JSON.parse(
        await readFile(
          join(workspace, '.adt/objects/CLAS/zcl_sample.clas.adt.json'),
          'utf8',
        ),
      ).state,
    ).toBe('deleted');
  });

  it('fails before source reads when an indexed file was edited locally', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      mode: 'base',
      config,
    });
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'local edit\n',
    );
    ports.readSource.mockClear();

    await expect(
      flow.checkout({ root: workspace, transports: ['DEVK900001'], config }),
    ).rejects.toMatchObject({
      code: 'working_tree_diverged',
      details: {
        object: expect.any(String),
        path: 'src/feature/zcl_sample.clas.abap',
      },
    });
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('local edit\n');
  });

  it('validates exactness for the complete scope before any source read', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.entries.push({
      object: {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_ZZZ_INEXACT',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: 'main' },
      sourceTransport: 'DEVK900001',
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        message: 'No exact version belongs to the scope.',
      },
    });
    const ports = dependencies(() => current);

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
      }),
    ).rejects.toMatchObject({ code: 'manifest_inexact' });
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
    await expect(
      readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('indexes an inexact transport without reading or materializing source', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.entries.push({
      object: {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_ZZZ_INEXACT',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: 'main' },
      sourceTransport: 'DEVK900001',
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        message: 'No exact version belongs to the scope.',
      },
    });
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).index({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.changed).toEqual([]);
    expect(result.skipped).toEqual([
      {
        object: 'CLAS/ZCL_ZZZ_INEXACT',
        component: 'main',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
    await expect(
      readFile(join(workspace, 'src/feature/zcl_sample.clas.abap'), 'utf8'),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(
      readFile(
        join(workspace, '.adt/objects/CLAS/zcl_zzz_inexact.clas.adt.json'),
        'utf8',
      ),
    ).resolves.toContain('SOURCE_HISTORY_SCOPE_VERSION_MISSING');
  });

  it('indexes only a manifest-inexact checkout when the caller explicitly opts in', async () => {
    const workspace = await root();
    const current = manifest('added', undefined, version('prior-task'));
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    await rm(join(workspace, '.adt/objects/CLAS/zcl_sample.clas.adt.json'));
    current.entries[0]!.object.pgmid = 'r3tr';
    current.entries[0]!.object.type = 'clas';
    current.entries[0]!.object.name = 'zcl_sample';
    ports.readSource.mockClear();
    ports.loadObject.mockClear();
    current.entries.push({
      object: {
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZNEW_PROGRAM',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: 'main' },
      sourceTransport: 'DEVK900001',
      changeKind: 'added',
      exact: true,
      head: version('new-program'),
    });
    current.entries.push({
      object: {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_ZZZ_INEXACT',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: 'main' },
      sourceTransport: 'DEVK900001',
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        message: 'No exact version belongs to the scope.',
      },
    });

    await expect(
      flow.checkout({
        root: workspace,
        transports: ['DEVK900001'],
        mode: 'base',
        config,
        indexOnInexact: true,
      }),
    ).resolves.toMatchObject({
      mode: 'base',
      indexedOnly: true,
      changed: [],
      absentObjects: ['R3TR/PROG/ZNEW_PROGRAM'],
      skipped: [
        {
          object: 'CLAS/ZCL_ZZZ_INEXACT',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
          sourceTransport: 'DEVK900001',
        },
      ],
      sapCalls: { source: 0 },
    });
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source prior-task\n');
  });

  it('indexes inventory without requiring a materializing format plugin', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('after')),
    );
    ports.format = { ...format, materialize: undefined };

    await expect(
      createAdtFlowService(ports).index({
        root: workspace,
        transports: ['DEVK900001'],
        config,
      }),
    ).resolves.toMatchObject({
      descriptors: ['.adt/tr/DEVK900001.json'],
      sapCalls: { source: 0 },
    });
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
  });

  it('limits metadata lookups while calculating indexed base absence', async () => {
    const workspace = await root();
    const current = manifest('added', undefined, version('first'));
    current.entries.push(
      {
        object: {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'ZCL_EXTRA',
          packageName: 'ZROOT_FEATURE',
        },
        component: { id: 'main' },
        sourceTransport: 'DEVK900001',
        changeKind: 'added',
        exact: true,
        head: version('second'),
      },
      {
        object: {
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'ZCL_INEXACT',
          packageName: 'ZROOT_FEATURE',
        },
        component: { id: 'main' },
        sourceTransport: 'DEVK900001',
        changeKind: 'ambiguous',
        exact: false,
        diagnostic: {
          code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
          message: 'No exact version belongs to the scope.',
        },
      },
    );
    const ports = dependencies(() => current);
    let active = 0;
    let maximumActive = 0;
    ports.loadObject.mockImplementation(async (identity) => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return {
        object: { name: identity.name },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
        applicationComponent: 'ZAPP',
      };
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      mode: 'base',
      indexOnInexact: true,
      config: {
        ...config,
        concurrency: { metadata: 1 },
        include: { objectTypes: ['CLAS'], applicationComponents: ['ZAPP'] },
      },
    });

    expect(result.indexedOnly).toBe(true);
    expect(maximumActive).toBe(1);
    expect(ports.loadObject).toHaveBeenCalledTimes(3);
  });

  it('retains existing exact object descriptors in a refreshed inventory', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    ports.readSource.mockClear();
    ports.loadObject.mockClear();

    await flow.index({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    const transport = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    ) as { objects: string[] };
    expect(transport.objects).toEqual([
      '.adt/objects/CLAS/zcl_sample.clas.adt.json',
    ]);
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(ports.loadObject).not.toHaveBeenCalled();
  });

  it('materializes the exact subset only when partial mode explicitly opts in', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.entries.push({
      object: {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_ZZZ_INEXACT',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: 'main' },
      sourceTransport: 'DEVK900001',
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_INTERVENING_VERSION',
        message: 'A version from another transport occurs inside this scope.',
      },
    });
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });

    expect(result.changed).toContain('src/feature/zcl_sample.clas.abap');
    expect(result.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          object: 'CLAS/ZCL_ZZZ_INEXACT',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900001',
        }),
      ]),
    );
    const descriptor = JSON.parse(
      await readFile(join(workspace, '.adt/tr/DEVK900001.json'), 'utf8'),
    );
    expect(descriptor.incomplete).toBe(true);
    expect(descriptor.objects).toContain(
      '.adt/objects/CLAS/zcl_zzz_inexact.clas.adt.json',
    );
    const omitted: unknown = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/CLAS/zcl_zzz_inexact.clas.adt.json'),
        'utf8',
      ),
    );
    expect(omitted).toMatchObject({
      state: 'omitted',
      identity: {
        canonical: 'R3TR/CLAS/ZCL_ZZZ_INEXACT',
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_ZZZ_INEXACT',
      },
      ownedFiles: [],
      selections: [],
      omissions: [
        {
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900001',
        },
      ],
    });
    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
        partial: true,
      }),
    ).resolves.toMatchObject({
      skipped: expect.arrayContaining([
        expect.objectContaining({ object: 'CLAS/ZCL_ZZZ_INEXACT' }),
      ]),
    });
  });

  it('preserves unowned pre-existing files when a partial omission is retried', async () => {
    const workspace = await root();
    // The file already exists from an earlier flow-managed import, and its
    // descriptor no longer records ownership for it.
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'source before\n',
    );
    // First attempt: inexact history in partial mode leaves an omitted
    // descriptor that owns no files.
    let current = manifest('modified', version('before'), version('after'));
    current.entries[0] = {
      ...current.entries[0],
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_INTERVENING_VERSION',
        message: 'A version from another transport occurs inside this scope.',
      },
    };
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });
    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/CLAS/zcl_sample.clas.adt.json'),
        'utf8',
      ),
    ) as { state: string; ownedFiles: unknown[] };
    expect(omitted.state).toBe('omitted');
    expect(omitted.ownedFiles).toEqual([]);

    // Retry: the history is now exact and the object materializes again.
    // The pre-existing file is not adopted without recorded ownership: the
    // retry is rejected with the unowned-collision guard and the unowned
    // bytes are preserved instead of being overwritten silently.
    current = manifest('modified', version('before'), version('after'));
    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
      }),
    ).rejects.toThrow(/unowned/);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source before\n');
    const stillOmitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/CLAS/zcl_sample.clas.adt.json'),
        'utf8',
      ),
    ) as { state: string };
    expect(stillOmitted.state).toBe('omitted');
  });

  it('materializes an omitted object on retry when the leftover file matches the desired content', async () => {
    const workspace = await root();
    // The file already exists from an earlier flow-managed import and its
    // bytes equal what the retry wants to materialize: adopting it cannot
    // lose unowned work, so the retry must materialize (issue #373).
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'source after\n',
    );
    let current = manifest('modified', version('before'), version('after'));
    current.entries[0] = {
      ...current.entries[0],
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_INTERVENING_VERSION',
        message: 'A version from another transport occurs inside this scope.',
      },
    };
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });
    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/CLAS/zcl_sample.clas.adt.json'),
        'utf8',
      ),
    ) as { state: string; ownedFiles: { path: string }[] };
    expect(omitted.state).toBe('omitted');
    expect(omitted.ownedFiles).toEqual([]);

    current = manifest('modified', version('before'), version('after'));
    const retry = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    // The matching file is adopted as unchanged, not rewritten; the only
    // other desired source file (the XML metadata) is written fresh and
    // only the descriptor metadata is recorded separately.
    expect(retry.unchanged).toContain('src/feature/zcl_sample.clas.abap');
    expect(retry.changed).toEqual(['src/feature/zcl_sample.clas.xml']);
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source after\n');
    const present = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/CLAS/zcl_sample.clas.adt.json'),
        'utf8',
      ),
    ) as { state: string; ownedFiles: { path: string }[] };
    expect(present.state).toBe('present');
    expect(present.ownedFiles.map((file) => file.path)).toEqual(
      expect.arrayContaining([
        'src/feature/zcl_sample.clas.abap',
        'src/feature/zcl_sample.clas.xml',
      ]),
    );
  });

  it('rejects an unowned symlink at a desired path even when its target matches', async () => {
    const workspace = await root();
    // The desired path holds a symlink whose target file carries exactly
    // the desired bytes: content-equality adoption must not claim the
    // link, because a later cleanup or deletion could remove it.
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(join(workspace, 'target.txt'), 'source after\n');
    await symlink(
      join(workspace, 'target.txt'),
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
    );
    let current = manifest('modified', version('before'), version('after'));
    current.entries[0] = {
      ...current.entries[0],
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_INTERVENING_VERSION',
        message: 'A version from another transport occurs inside this scope.',
      },
    };
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });
    current = manifest('modified', version('before'), version('after'));
    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
      }),
    ).rejects.toThrow(/unowned/);
    // The link and its target survive untouched.
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('source after\n');
    expect(
      (
        await lstat(join(workspace, 'src/feature/zcl_sample.clas.abap'))
      ).isSymbolicLink(),
    ).toBe(true);
  });

  it('preserves unowned files on a deletion retry and reports the typed reason', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('deleted', version('before'), undefined),
    );
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    // A later, external process leaves a matching file behind. The tombstone
    // descriptor records no ownership for it, so the deletion retry must
    // keep the bytes and report the skipped file with a typed reason.
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'unowned leftover\n',
    );

    // verifyInventory forces the full manifest path: the exact-head fast
    // path trusts the recorded head state and does not inspect strays.
    const retry = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      verifyInventory: true,
    });
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('unowned leftover\n');
    expect(retry.removed).toEqual([]);
    expect(retry.skipped).toEqual([
      {
        object: 'R3TR/CLAS/ZCL_SAMPLE',
        component: 'files',
        diagnostic: 'DELETION_OWNERSHIP_NOT_RECORDED',
      },
    ]);
  });

  it('rejects a file that appears at an unowned desired path after planning', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const plan = await planRepositoryChanges(
      workspace,
      [
        {
          path: 'src/feature/zcl_sample.clas.abap',
          content: 'materialized\n',
          role: 'source',
          sourceComponent: 'main',
          owner: 'R3TR/CLAS/ZCL_SAMPLE',
        },
      ],
      new Set(),
    );
    expect(plan.absentWrites).toEqual(['src/feature/zcl_sample.clas.abap']);
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'planted between plan and apply\n',
    );
    await expect(applyRepositoryPlan(workspace, plan)).rejects.toThrow(
      /appeared at an unowned desired path/,
    );
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe('planted between plan and apply\n');
  });

  it('rolls back a linked absent write and preserves the colliding external file', async () => {
    const workspace = await root();
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    const plan = await planRepositoryChanges(
      workspace,
      [
        {
          path: 'src/feature/zcl_first.clas.abap',
          content: 'first materialized\n',
          role: 'source',
          sourceComponent: 'main',
          owner: 'R3TR/CLAS/ZCL_FIRST',
        },
        {
          path: 'src/feature/zcl_second.clas.abap',
          content: 'second materialized\n',
          role: 'source',
          sourceComponent: 'main',
          owner: 'R3TR/CLAS/ZCL_SECOND',
        },
      ],
      new Set(),
    );
    expect(plan.absentWrites).toEqual([
      'src/feature/zcl_first.clas.abap',
      'src/feature/zcl_second.clas.abap',
    ]);
    await writeFile(
      join(workspace, 'src/feature/zcl_second.clas.abap'),
      'planted between plan and apply\n',
    );
    await expect(applyRepositoryPlan(workspace, plan)).rejects.toMatchObject({
      code: 'working_tree_diverged',
    });
    // The first publish was created by this apply: the rollback removes it.
    await expect(
      readFile(join(workspace, 'src/feature/zcl_first.clas.abap'), 'utf8'),
    ).rejects.toThrow();
    // The second destination held external bytes: the rollback keeps them.
    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_second.clas.abap'),
        'utf8',
      ),
    ).toBe('planted between plan and apply\n');
  });

  it('rejects a partial omission when its preserved indexed source was edited', async () => {
    const workspace = await root();
    let current = manifest('modified', version('before'), version('after'));
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);

    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    await writeFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'local edit\n',
    );
    current = manifest('modified', version('before'), version('after'));
    current.entries[0]!.exact = false;
    current.entries[0]!.changeKind = 'ambiguous';
    current.entries[0]!.diagnostic = {
      code: 'SOURCE_HISTORY_INTERVENING_VERSION',
      message: 'A version from another transport occurs inside this scope.',
    };
    ports.readSource.mockClear();

    await expect(
      flow.checkout({
        root: workspace,
        transports: ['DEVK900001'],
        config,
        partial: true,
      }),
    ).rejects.toMatchObject({ code: 'working_tree_diverged' });
    expect(ports.readSource).not.toHaveBeenCalled();
  });

  it('skips unsupported objects while materializing supported objects from the same transport', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.entries.push(unsupportedEntry());
    const ports = dependencies(() => current);
    ports.readSource.mockResolvedValue('stable source\n');
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: 'TABD/PAYHX01',
        component: 'object',
        diagnostic: 'OBJECT_TYPE_UNSUPPORTED',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(result.changed).toContain('src/feature/zcl_sample.clas.abap');
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
  });

  it('indexes an unsupported partial object even without a diagnostic from SAP', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    const unsupported = unsupportedEntry();
    delete unsupported.diagnostic;
    current.entries.push(unsupported);
    const ports = dependencies(() => current);
    ports.readSource.mockResolvedValue('stable source\n');
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });

    await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });

    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/TABD/payhx01.tabd.adt.json'),
        'utf8',
      ),
    );
    expect(omitted.omissions).toEqual([
      {
        component: 'object',
        diagnostic: 'UNSUPPORTED',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('skips an unsupported diagnostic even when its manifest change kind is ambiguous', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.entries.push(unsupportedDiagnosticEntry());
    const ports = dependencies(() => current);
    ports.readSource.mockResolvedValue('stable source\n');
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: 'METH/ZCL_TR_LOAN_CUSTOM_ENTITY FETCH_DATA_LIST',
        component: 'object',
        diagnostic: 'OBJECT_TYPE_UNSUPPORTED',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(result.changed).toEqual([
      'src/feature/zcl_sample.clas.abap',
      'src/feature/zcl_sample.clas.xml',
    ]);
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.readSource).toHaveBeenCalledTimes(1);
  });

  it('reports SNOTE correction instructions as skipped with their dedicated diagnostic', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.entries.push(noteInstructionEntry());
    const ports = dependencies(() => current);
    ports.readSource.mockResolvedValue('stable source\n');
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.skipped).toEqual([
      {
        object: 'CINS/0001089198',
        component: 'object',
        diagnostic: 'SNOTE_CORRECTION_INSTRUCTION',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(result.changed).toContain('src/feature/zcl_sample.clas.abap');
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
  });

  function classComponentEntry(
    componentId: string,
    overrides: Partial<TransportSourceManifest['entries'][number]> = {},
  ): TransportSourceManifest['entries'][number] {
    return {
      object: {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'ZCL_SAMPLE',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: componentId },
      sourceTransport: 'DEVK900001',
      changeKind: 'modified',
      exact: true,
      base: version('00048'),
      head: version('00050'),
      ...overrides,
    };
  }

  const DERIVED_DIAGNOSTIC = {
    code: 'SOURCE_COMPONENT_SCOPE_DERIVED' as const,
    message:
      'No source version is attributed to the requested transport scope; boundaries are derived from sibling in-scope versions 00048..00050.',
  };

  it('materializes derived components and reports their provenance caveat', async () => {
    const workspace = await root();
    const current = manifest('modified', version('00048'), version('00050'));
    current.entries.push(
      classComponentEntry('definitions', {
        exact: false,
        diagnostic: DERIVED_DIAGNOSTIC,
      }),
    );
    const ports = dependencies(() => current);
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(result.skipped).toEqual([]);
    expect(result.derived).toEqual([
      {
        object: 'CLAS/ZCL_SAMPLE',
        component: 'definitions',
        diagnostic: 'SOURCE_COMPONENT_SCOPE_DERIVED',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(result.changed).toEqual([
      'src/feature/zcl_sample.clas.abap',
      'src/feature/zcl_sample.clas.definitions.abap',
      'src/feature/zcl_sample.clas.xml',
    ]);
  });

  it('assesses a derived class-part retry report as complete with caveats', async () => {
    const workspace = await root();
    let current = manifest('modified', version('00048'), version('00050'));
    const classParts = [
      'definitions',
      'implementations',
      'macros',
      'testclasses',
    ];
    for (const component of classParts) {
      current.entries.push(
        classComponentEntry(component, {
          exact: false,
          base: undefined,
          head: undefined,
          diagnostic: {
            code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
            message:
              'No source version is attributed to the requested transport scope.',
          },
        }),
      );
    }
    const ports = dependencies(() => current);
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });
    const service = createAdtFlowService(ports);

    const first = await service.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });
    expect(first.skipped).toEqual(
      classParts.map((component) => ({
        object: 'CLAS/ZCL_SAMPLE',
        component,
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      })),
    );

    current = manifest('modified', version('00048'), version('00050'));
    for (const component of classParts) {
      current.entries.push(
        classComponentEntry(component, {
          exact: false,
          diagnostic: DERIVED_DIAGNOSTIC,
        }),
      );
    }
    const result = await service.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    const descriptorPath = result.descriptors.find((path) =>
      path.endsWith('zcl_sample.clas.adt.json'),
    );
    if (descriptorPath === undefined) {
      throw new Error('expected class descriptor path');
    }
    const descriptor = objectDescriptorSchema.parse(
      JSON.parse(await readFile(join(workspace, descriptorPath), 'utf8')),
    );
    const fileEvidence = new Map(
      await Promise.all(
        descriptor.ownedFiles.map(
          async (file) =>
            [
              file.path,
              sha256(await readFile(join(workspace, file.path))),
            ] as const,
        ),
      ),
    );

    const assessment = assessFlowCheckoutCoverage({
      report: createFlowCheckoutReport(result),
      descriptors: [descriptor],
      fileEvidence,
    });

    expect(assessment).toMatchObject({
      status: 'complete',
      sourceExactness: 'verified',
      omissions: [],
      derived: classParts.map((component) => ({
        object: 'CLAS/ZCL_SAMPLE',
        component,
        diagnostic: 'SOURCE_COMPONENT_SCOPE_DERIVED',
        sourceTransport: 'DEVK900001',
      })),
    });
  });

  it('skips the whole class when its main component is unavailable', async () => {
    const workspace = await root();
    const current = manifest('modified', version('00048'), version('00050'));
    current.entries[0] = classComponentEntry('main', {
      changeKind: 'ambiguous',
      exact: false,
      base: undefined,
      head: undefined,
      diagnostic: {
        code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        message:
          'No source version is attributed to the requested transport scope.',
      },
    });
    current.entries.push(
      classComponentEntry('definitions', {
        exact: false,
        diagnostic: DERIVED_DIAGNOSTIC,
      }),
    );
    const ports = dependencies(() => current);
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });

    expect(result.changed).toEqual([]);
    expect(result.derived ?? []).toEqual([]);
    expect(result.skipped).toEqual([
      {
        object: 'CLAS/ZCL_SAMPLE',
        component: 'main',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
      {
        object: 'CLAS/ZCL_SAMPLE',
        component: 'definitions',
        diagnostic: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        sourceTransport: 'DEVK900001',
      },
    ]);
  });

  it('persists the SNOTE correction-instruction omission in partial mode', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    current.entries.push(noteInstructionEntry());
    const ports = dependencies(() => current);
    ports.readSource.mockResolvedValue('stable source\n');
    ports.loadObject.mockResolvedValue({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    });

    await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
      partial: true,
    });

    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/CINS/0001089198.cins.adt.json'),
        'utf8',
      ),
    );
    expect(omitted.omissions).toEqual([
      {
        component: 'object',
        diagnostic: 'SNOTE_CORRECTION_INSTRUCTION',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(omitted.state).toBe('omitted');
  });

  it('reconciles a package reassignment as old-path removal plus new-path writes', async () => {
    const workspace = await root();
    let current = manifest(
      'modified',
      version('old'),
      version('first'),
      'DEVK900001',
    );
    let packagePath = ['ZROOT', 'ZROOT_OLD'];
    const ports = dependencies(() => current);
    ports.readSource.mockImplementation(async () => 'stable source\n');
    ports.loadObject.mockImplementation(async () => ({
      object: { name: 'ZCL_SAMPLE' },
      packagePath,
    }));
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    current = manifest(
      'modified',
      version('first'),
      version('second'),
      'DEVK900002',
    );
    packagePath = ['ZROOT', 'ZROOT_NEW'];
    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900002'],
      config,
    });

    await expect(
      readFile(join(workspace, 'src/old/zcl_sample.clas.abap')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    expect(
      await readFile(join(workspace, 'src/new/zcl_sample.clas.abap'), 'utf8'),
    ).toBe('stable source\n');
    expect(result.moved).toEqual([
      {
        from: 'src/old/zcl_sample.clas.abap',
        to: 'src/new/zcl_sample.clas.abap',
      },
      {
        from: 'src/old/zcl_sample.clas.xml',
        to: 'src/new/zcl_sample.clas.xml',
      },
    ]);
    expect(result.changed).toEqual([]);
    expect(result.removed).toEqual([]);
  });

  it('reconstructs the same source tree after the optional index is removed', async () => {
    const workspace = await root();
    const ports = dependencies(() =>
      manifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);
    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    const before = await readFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'utf8',
    );
    await rm(join(workspace, '.adt'), { recursive: true, force: true });
    ports.readSource.mockClear();

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });

    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe(before);
    expect(result.fastPath).toBe('none');
    expect(ports.readSource).toHaveBeenCalledOnce();
  });

  it('does not remove indexed files for objects excluded by application component', async () => {
    const workspace = await root();
    const current = manifest('modified', version('before'), version('after'));
    const ports = dependencies(() => current);
    const flow = createAdtFlowService(ports);

    await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config,
    });
    const existing = await readFile(
      join(workspace, 'src/feature/zcl_sample.clas.abap'),
      'utf8',
    );

    ports.loadObject.mockImplementation(async () => ({
      object: { name: 'ZCL_SAMPLE' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      applicationComponent: 'ZOTHER',
    }));
    const filtered = await flow.checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: {
        ...config,
        include: { applicationComponents: ['ZAPP'] },
      },
    });

    expect(
      await readFile(
        join(workspace, 'src/feature/zcl_sample.clas.abap'),
        'utf8',
      ),
    ).toBe(existing);
    expect(filtered.removed).toEqual([]);
    expect(filtered.changed).toEqual([]);
    expect(filtered.sapCalls.metadata).toBeGreaterThanOrEqual(1);
  });

  it('does not record unsupported objects excluded by application component', async () => {
    const workspace = await root();
    const current: TransportSourceManifest = {
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      inventory: [],
      entries: [unsupportedEntry()],
    };
    const ports = dependencies(() => current);
    ports.loadObject.mockResolvedValue({
      object: { name: 'PAYHX01' },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
      applicationComponent: 'ZOTHER',
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: {
        ...config,
        include: { applicationComponents: ['ZAPP'] },
      },
    });

    expect(result.skipped).toEqual([]);
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
  });

  it('skips metadata-load-failed objects without re-loading metadata when an application component filter is configured', async () => {
    const workspace = await root();
    const current: TransportSourceManifest = {
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      inventory: [],
      entries: [metadataLoadFailedEntry()],
    };
    const ports = dependencies(() => current);
    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: {
        ...config,
        include: { applicationComponents: ['ZAPP'] },
      },
    });

    expect(result.skipped).toEqual([
      {
        object: 'TABD/PAYHX01',
        component: 'object',
        diagnostic: 'OBJECT_METADATA_LOAD_FAILED',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(ports.loadObject).not.toHaveBeenCalled();
  });

  it('records unsupported objects in skipped when loadObject fails during application component filtering', async () => {
    const workspace = await root();
    const current: TransportSourceManifest = {
      requestedTransports: ['DEVK900001'],
      scopeTransports: ['DEVK900001'],
      inventory: [],
      entries: [unsupportedEntry()],
    };
    const ports = dependencies(() => current);
    ports.loadObject.mockRejectedValue(
      new AdtFlowError(
        'object_metadata_unavailable',
        'ADT returned an unsupported object metadata model.',
        { object: 'R3TR/TABD/PAYHX01' },
      ),
    );

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: ['DEVK900001'],
      config: {
        ...config,
        include: { applicationComponents: ['ZAPP'] },
      },
    });

    expect(result.skipped).toEqual([
      {
        object: 'TABD/PAYHX01',
        component: 'object',
        diagnostic: 'OBJECT_TYPE_UNSUPPORTED',
        sourceTransport: 'DEVK900001',
      },
    ]);
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
  });
});

describe('pre-resolved metadata skip-fast', () => {
  it('skips identities whose manifest diagnostic already forbids owner metadata loading', async () => {
    const codes = [
      'OBJECT_METADATA_HTTP_ERROR',
      'OBJECT_METADATA_LOAD_FAILED',
      'OBJECT_METADATA_NOT_FOUND',
      'OBJECT_METADATA_TRANSPORT_ERROR',
      'DOCU_SUBOBJECT_UNSUPPORTED',
      'DMC_MIGRATION_OBJECT_UNSUPPORTED',
      'WAPP_BSP_SUBOBJECT_UNSUPPORTED',
      'BSP_OBJECT_UNSUPPORTED',
      'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
      'MIME_OBJECT_UNSUPPORTED',
      'OTR_TEXT_OBJECT_UNSUPPORTED',
      'TOBJ_MAINTENANCE_OBJECT_UNSUPPORTED',
      'DMEE_FORMAT_TREE_UNSUPPORTED',
      'VIEW_MAINTENANCE_OBJECT_UNSUPPORTED',
      'SAPSCRIPT_TEXT_OBJECT_UNSUPPORTED',
      'AUTH_GROUP_OBJECT_UNSUPPORTED',
      'WORKFLOW_OBJECT_UNSUPPORTED',
      'TRANSACTION_OBJECT_UNSUPPORTED',
      'AUTH_DEFAULT_OBJECT_UNSUPPORTED',
      'ENHO_SUBTYPE_UNSUPPORTED',
      'SNOTE_CORRECTION_INSTRUCTION',
      'SNOTE_SAP_NOTE',
    ];
    const entries = [
      ...codes.map((code, index) => ({
        object: { pgmid: 'R3TR', type: 'PROG', name: `ZOBJ${index}` },
        sourceTransport: 'DEVK900002',
        changeKind: 'modified',
        exact: false,
        diagnostic: { code, message: 'bounded' },
      })),
      // OBJECT_METADATA_UNAVAILABLE is not a load failure: the identity must
      // still go through the load path.
      {
        object: { pgmid: 'R3TR', type: 'PROG', name: 'ZOBJ_LOAD' },
        sourceTransport: 'DEVK900002',
        changeKind: 'modified',
        exact: false,
        diagnostic: { code: 'OBJECT_METADATA_UNAVAILABLE', message: 'bounded' },
      },
    ] as unknown as TransportSourceManifest['entries'];
    const toSkipped = vi.fn(
      (
        entry: TransportSourceManifest['entries'][number],
      ): FlowSkippedObject => ({
        object: `${entry.object.type}/${entry.object.name}`,
        component: 'object',
        diagnostic: entry.diagnostic?.code ?? 'UNSPECIFIED',
      }),
    );
    const limiter = { run: vi.fn(async (fn: () => Promise<unknown>) => fn()) };

    const ctx = {
      calls: { metadata: 0 },
      config: {
        format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
      },
      dependencies: {
        loadObject: vi.fn(async () => ({ metadataCalls: 1 })),
      },
    };
    const skipped = await filterSkippedByApplicationComponent(
      entries,
      ctx as unknown as Parameters<
        typeof filterSkippedByApplicationComponent
      >[1],
      limiter as unknown as Parameters<
        typeof filterSkippedByApplicationComponent
      >[2],
      toSkipped,
    );
    expect(ctx.dependencies.loadObject).toHaveBeenCalledTimes(1);

    // All identities end up skipped; exactly one (the non-load-failure one)
    // went through the load path to get there.
    expect(skipped).toHaveLength(codes.length + 1);
    expect(limiter.run).toHaveBeenCalledTimes(1);
    expect(skipped.map((row) => row.diagnostic)).toEqual([
      ...codes,
      'OBJECT_METADATA_UNAVAILABLE',
    ]);
  });
});

const progFormat: FormatPlugin = {
  id: 'abapgit',
  description: 'include fixture',
  supportedTypes: ['PROG'],
  getHandler: () => undefined,
  parseFilename(filename) {
    const match = /^(?<name>.+)\.prog\.(?<extension>abap|xml)$/.exec(filename);
    return match?.groups
      ? {
          name: (match.groups['name'] ?? '').toUpperCase(),
          type: 'PROG',
          extension: match.groups['extension'] ?? '',
        }
      : undefined;
  },
  async materialize(input) {
    const object = input.object as { name: string; kind?: string };
    const subc = object.kind === 'include' ? 'I' : '1';
    const prefix = `src/${object.name.toLowerCase()}.prog`;
    return {
      files: [
        {
          path: `${prefix}.abap`,
          content: input.sources?.['main'] ?? '',
          role: 'source' as const,
          sourceComponent: 'main',
        },
        {
          path: `${prefix}.xml`,
          content: `<PROGDIR NAME="${object.name}" SUBC="${subc}"/>\n`,
          role: 'metadata' as const,
        },
      ],
    };
  },
};

function includeManifest(
  changeKind: 'added' | 'modified',
  base: SourceVersionRef | undefined,
  head: SourceVersionRef | undefined,
  transport = 'DEVK900101',
): TransportSourceManifest {
  return {
    requestedTransports: [transport],
    scopeTransports: [transport],
    inventory: [
      {
        pgmid: 'R3TR',
        type: 'PROG/I',
        name: 'ZDEMO_INCL_01',
        wbtype: 'PROG/I',
        uri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
        objFunc: '',
        sourceTransport: transport,
      },
    ],
    entries: [
      {
        object: {
          pgmid: 'R3TR',
          type: 'PROG/I',
          name: 'ZDEMO_INCL_01',
          packageName: 'ZROOT_FEATURE',
        },
        component: { id: 'main' },
        sourceTransport: transport,
        changeKind,
        exact: true,
        ...(base ? { base } : {}),
        ...(head ? { head } : {}),
      },
    ],
  };
}

function multiEntryIncludeManifest(
  types: readonly ('PROG' | 'PROG/P' | 'PROG/I' | 'PROG/FF')[],
  base: SourceVersionRef | undefined,
  head: SourceVersionRef | undefined,
  transport = 'DEVK900101',
): TransportSourceManifest {
  const components = ['main', 'helper'];
  return {
    requestedTransports: [transport],
    scopeTransports: [transport],
    inventory: [],
    entries: types.map((type, index) => ({
      object: {
        pgmid: 'R3TR',
        type,
        name: 'ZDEMO_INCL_01',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: components[index] ?? 'main' },
      sourceTransport: transport,
      changeKind: 'modified' as const,
      exact: true,
      ...(base ? { base } : {}),
      ...(head ? { head } : {}),
    })),
  };
}

function includeDependencies(
  current: () => TransportSourceManifest,
): FlowCheckoutDependencies & {
  buildManifest: ReturnType<typeof vi.fn>;
  readSource: ReturnType<typeof vi.fn>;
  loadObject: ReturnType<typeof vi.fn>;
} {
  return {
    format: progFormat,
    buildManifest: vi.fn(async () => current()),
    readSource: vi.fn(
      async (selected: SourceVersionRef) => `source ${selected.id}\n`,
    ),
    loadObject: vi.fn(async (identity: FlowObjectIdentity) => {
      expect(identity.adtType).toBe('PROG/I');
      return {
        object: { name: identity.name, kind: 'include' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
        metadataCalls: 1,
      };
    }),
  };
}

const includeConfig = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
  include: { objectTypes: ['PROG'] },
};

describe('transport checkout of ADT subtypes (PROG/I includes)', () => {
  it('materializes an include on a fresh head checkout and writes a present descriptor', async () => {
    const workspace = await root();
    const ports = includeDependencies(() =>
      includeManifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      config: includeConfig,
    });

    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject.mock.calls[0]?.[0]).toMatchObject({
      adtType: 'PROG/I',
      type: 'PROG',
      name: 'ZDEMO_INCL_01',
      canonical: 'R3TR/PROG/ZDEMO_INCL_01',
    });

    expect(result.changed.sort()).toEqual([
      'src/zdemo_incl_01.prog.abap',
      'src/zdemo_incl_01.prog.xml',
    ]);

    const abap = await readFile(
      join(workspace, 'src/zdemo_incl_01.prog.abap'),
      'utf8',
    );
    const xml = await readFile(
      join(workspace, 'src/zdemo_incl_01.prog.xml'),
      'utf8',
    );
    expect(abap).toBe('source after\n');
    expect(xml).toContain('SUBC="I"');

    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zdemo_incl_01.prog.adt.json'),
        'utf8',
      ),
    ) as Record<string, unknown>;
    expect(descriptor['state']).toBe('present');
    expect(descriptor['identity']).toMatchObject({
      canonical: 'R3TR/PROG/ZDEMO_INCL_01',
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_INCL_01',
    });
    // The persisted descriptor identity must not carry the ADT subtype.
    expect((descriptor['identity'] as Record<string, unknown>)['adtType']).toBe(
      undefined,
    );
  });

  it('materializes an include on a fresh base checkout of an added object', async () => {
    const workspace = await root();
    const ports = includeDependencies(() =>
      includeManifest('added', version('before'), undefined),
    );
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      mode: 'base',
      config: includeConfig,
    });

    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject.mock.calls[0]?.[0]).toMatchObject({
      adtType: 'PROG/I',
    });
    expect(result.changed.sort()).toEqual([
      'src/zdemo_incl_01.prog.abap',
      'src/zdemo_incl_01.prog.xml',
    ]);
    const xml = await readFile(
      join(workspace, 'src/zdemo_incl_01.prog.xml'),
      'utf8',
    );
    expect(xml).toContain('SUBC="I"');
  });

  it('retries a head checkout over a pre-existing omitted descriptor', async () => {
    const workspace = await root();
    // Seed a pre-existing omitted descriptor for the include so the retry
    // path rewrites it to present instead of treating it as a fresh object.
    const descriptorPath = '.adt/objects/PROG/zdemo_incl_01.prog.adt.json';
    await mkdir(join(workspace, '.adt/objects/PROG'), { recursive: true });
    await writeFile(
      join(workspace, descriptorPath),
      JSON.stringify({
        schemaVersion: 1,
        formatVersion: 1,
        identity: {
          canonical: 'R3TR/PROG/ZDEMO_INCL_01',
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZDEMO_INCL_01',
        },
        state: 'omitted',
        packagePath: [],
        selections: [],
        ownedFiles: [],
        omissions: [
          {
            component: 'main',
            diagnostic: 'MANIFEST_INEXACT',
            sourceTransport: 'DEVK900101',
          },
        ],
        configDigest: '0'.repeat(64),
        formatDigest: '0'.repeat(64),
      }),
    );

    const ports = includeDependencies(() =>
      includeManifest('modified', version('before'), version('after')),
    );
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      config: includeConfig,
    });

    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject.mock.calls[0]?.[0]).toMatchObject({
      adtType: 'PROG/I',
    });
    expect(result.changed.sort()).toEqual([
      'src/zdemo_incl_01.prog.abap',
      'src/zdemo_incl_01.prog.xml',
    ]);

    const descriptor = JSON.parse(
      await readFile(join(workspace, descriptorPath), 'utf8'),
    ) as Record<string, unknown>;
    expect(descriptor['state']).toBe('present');
    expect((descriptor['identity'] as Record<string, unknown>)['adtType']).toBe(
      undefined,
    );
  });

  it('passes the subtype to loadObject when the same canonical arrives as [PROG, PROG/I]', async () => {
    const workspace = await root();
    const ports = includeDependencies(() =>
      multiEntryIncludeManifest(
        ['PROG', 'PROG/I'],
        version('before'),
        version('after'),
      ),
    );
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      config: includeConfig,
    });

    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject.mock.calls[0]?.[0]).toMatchObject({
      type: 'PROG',
      canonical: 'R3TR/PROG/ZDEMO_INCL_01',
      adtType: 'PROG/I',
    });
    expect(result.changed.sort()).toEqual([
      'src/zdemo_incl_01.prog.abap',
      'src/zdemo_incl_01.prog.xml',
    ]);
    const xml = await readFile(
      join(workspace, 'src/zdemo_incl_01.prog.xml'),
      'utf8',
    );
    expect(xml).toContain('SUBC="I"');
  });

  it('keeps the subtype when the same canonical arrives as [PROG/I, PROG]', async () => {
    const workspace = await root();
    const ports = includeDependencies(() =>
      multiEntryIncludeManifest(
        ['PROG/I', 'PROG'],
        version('before'),
        version('after'),
      ),
    );
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      config: includeConfig,
    });

    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject.mock.calls[0]?.[0]).toMatchObject({
      type: 'PROG',
      canonical: 'R3TR/PROG/ZDEMO_INCL_01',
      adtType: 'PROG/I',
    });
    expect(result.changed.sort()).toEqual([
      'src/zdemo_incl_01.prog.abap',
      'src/zdemo_incl_01.prog.xml',
    ]);
    const xml = await readFile(
      join(workspace, 'src/zdemo_incl_01.prog.xml'),
      'utf8',
    );
    expect(xml).toContain('SUBC="I"');
  });

  it('passes the subtype to loadObject when skipped entries for one canonical arrive as [PROG, PROG/I]', async () => {
    const workspace = await root();
    const loadObject = vi.fn(async (identity: FlowObjectIdentity) => {
      expect(identity.adtType).toBe('PROG/I');
      return {
        object: { name: identity.name, kind: 'include' },
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
        applicationComponent: 'ZROOT_AC',
        metadataCalls: 1,
      };
    });
    const inexactEntry = (type: 'PROG' | 'PROG/I') => ({
      object: {
        pgmid: 'R3TR',
        type,
        name: 'ZDEMO_INCL_01',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: 'main' },
      sourceTransport: 'DEVK900101',
      changeKind: 'modified' as const,
      exact: false,
    });
    const ports: FlowCheckoutDependencies = {
      format: progFormat,
      buildManifest: vi.fn(async () => ({
        requestedTransports: ['DEVK900101'],
        scopeTransports: ['DEVK900101'],
        inventory: [],
        entries: [inexactEntry('PROG'), inexactEntry('PROG/I')],
      })),
      readSource: vi.fn(),
      loadObject,
    };
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      partial: true,
      config: {
        format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
        include: {
          objectTypes: ['PROG'],
          applicationComponents: ['ZROOT_AC'],
        },
      },
    });

    expect(loadObject).toHaveBeenCalledTimes(1);
    expect(loadObject.mock.calls[0]?.[0]).toMatchObject({
      type: 'PROG',
      canonical: 'R3TR/PROG/ZDEMO_INCL_01',
      adtType: 'PROG/I',
    });
    expect(result.skipped).toHaveLength(2);
  });

  it('normalizes inventoryResolutions owners to the descriptor main type', async () => {
    const workspace = await root();
    const manifest = includeManifest(
      'modified',
      version('before'),
      version('after'),
    );
    manifest.inventoryResolutions = [
      {
        outcome: 'resolved',
        object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_INCL_01' },
        sourceTransport: 'DEVK900101',
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG/I',
          name: 'ZDEMO_INCL_01',
          packageName: 'ZROOT_FEATURE',
        },
      },
      {
        outcome: 'resolved',
        object: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_INCL_01' },
        sourceTransport: 'DEVK900101',
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZDEMO_INCL_01',
        },
      },
      {
        outcome: 'non-source',
        object: { pgmid: 'R3TR', type: 'CINS', name: '0001089198' },
        sourceTransport: 'DEVK900101',
      },
    ];
    const ports = includeDependencies(() => manifest);
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      config: includeConfig,
    });

    // Both the raw PROG/I owner and the already-normalized PROG owner resolve
    // to the same persisted descriptor identity.
    expect(result.skipped).toEqual([]);
    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zdemo_incl_01.prog.adt.json'),
        'utf8',
      ),
    ) as { identity: { canonical: string } };
    expect(descriptor.identity.canonical).toBe('R3TR/PROG/ZDEMO_INCL_01');

    // Resolved owners keep the exact manifest-object shape (packageName in,
    // no adtType/canonical leak) but fold to the main type so they match the
    // descriptor identity above; non-source rows pass through untouched.
    expect(result.inventoryResolutions).toEqual([
      {
        outcome: 'resolved',
        object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_INCL_01' },
        sourceTransport: 'DEVK900101',
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZDEMO_INCL_01',
          packageName: 'ZROOT_FEATURE',
        },
      },
      {
        outcome: 'resolved',
        object: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_INCL_01' },
        sourceTransport: 'DEVK900101',
        repositoryObject: {
          pgmid: 'R3TR',
          type: 'PROG',
          name: 'ZDEMO_INCL_01',
        },
      },
      {
        outcome: 'non-source',
        object: { pgmid: 'R3TR', type: 'CINS', name: '0001089198' },
        sourceTransport: 'DEVK900101',
      },
    ]);
    const firstResolution = result.inventoryResolutions?.[0];
    expect(
      firstResolution && firstResolution.outcome === 'resolved'
        ? Object.keys(firstResolution.repositoryObject).sort()
        : [],
    ).toEqual(['name', 'packageName', 'pgmid', 'type']);

    // The checkout report carries the same normalized owners.
    expect(createFlowCheckoutReport(result).inventoryResolutions).toEqual(
      result.inventoryResolutions,
    );
  });

  it('materializes a main program and its standalone include as two independent objects', async () => {
    const workspace = await root();
    const mainHead = version('main-after');
    const includeHead = version('incl-after');
    // The manifest mirrors what the ADK resolver produces for a transport
    // holding both a main-program source (PROG/P) and a standalone include
    // source (PROG/I whose metadata carries a contextRef pointing at that
    // main program): two independent repository owners, each with a single
    // 'main' component.
    const manifest: TransportSourceManifest = {
      requestedTransports: ['DEVK900101'],
      scopeTransports: ['DEVK900101'],
      inventory: [
        {
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZDEMO_MAIN_PROG',
          wbtype: 'PROG/P',
          uri: '/sap/bc/adt/programs/programs/zdemo_main_prog',
          objFunc: '',
          sourceTransport: 'DEVK900101',
        },
        {
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZDEMO_INCL_01',
          wbtype: 'PROG/I',
          uri: '/sap/bc/adt/programs/includes/zdemo_incl_01',
          objFunc: '',
          sourceTransport: 'DEVK900101',
        },
      ],
      entries: [
        {
          object: {
            pgmid: 'R3TR',
            type: 'PROG',
            name: 'ZDEMO_MAIN_PROG',
            packageName: 'ZROOT_FEATURE',
          },
          component: { id: 'main' },
          sourceTransport: 'DEVK900101',
          changeKind: 'modified',
          exact: true,
          head: mainHead,
        },
        {
          object: {
            pgmid: 'R3TR',
            type: 'PROG/I',
            name: 'ZDEMO_INCL_01',
            packageName: 'ZROOT_FEATURE',
          },
          component: { id: 'main' },
          sourceTransport: 'DEVK900101',
          changeKind: 'modified',
          exact: true,
          head: includeHead,
        },
      ],
      inventoryResolutions: [
        {
          outcome: 'resolved',
          object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_MAIN_PROG' },
          sourceTransport: 'DEVK900101',
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG',
            name: 'ZDEMO_MAIN_PROG',
            packageName: 'ZROOT_FEATURE',
          },
        },
        {
          outcome: 'resolved',
          object: { pgmid: 'LIMU', type: 'REPS', name: 'ZDEMO_INCL_01' },
          sourceTransport: 'DEVK900101',
          repositoryObject: {
            pgmid: 'R3TR',
            type: 'PROG/I',
            name: 'ZDEMO_INCL_01',
            packageName: 'ZROOT_FEATURE',
          },
        },
      ],
    };
    const objects: Record<string, unknown> = {
      ZDEMO_MAIN_PROG: { name: 'ZDEMO_MAIN_PROG' },
      ZDEMO_INCL_01: { name: 'ZDEMO_INCL_01', kind: 'Include' },
    };
    const ports: FlowCheckoutDependencies = {
      format: abapgitFormatPlugin,
      buildManifest: vi.fn(async () => manifest),
      readSource: vi.fn(
        async (selected: SourceVersionRef) => `source ${selected.id}\n`,
      ),
      loadObject: vi.fn(async (identity: FlowObjectIdentity) => ({
        object: objects[identity.name],
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
        metadataCalls: 1,
      })),
    };
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      config: includeConfig,
    });

    expect(ports.loadObject).toHaveBeenCalledTimes(2);
    // Zero omissions: both inventory rows materialized, nothing skipped.
    expect(result.skipped).toEqual([]);
    expect(result.changed.sort()).toEqual([
      'src/feature/zdemo_incl_01.prog.abap',
      'src/feature/zdemo_incl_01.prog.xml',
      'src/feature/zdemo_main_prog.prog.abap',
      'src/feature/zdemo_main_prog.prog.xml',
    ]);
    const mainXml = await readFile(
      join(workspace, 'src/feature/zdemo_main_prog.prog.xml'),
      'utf8',
    );
    expect(mainXml).toMatch(/<SUBC>1<\/SUBC>/);
    const mainSource = await readFile(
      join(workspace, 'src/feature/zdemo_main_prog.prog.abap'),
      'utf8',
    );
    expect(mainSource).toBe('source main-after\n');
    const includeXml = await readFile(
      join(workspace, 'src/feature/zdemo_incl_01.prog.xml'),
      'utf8',
    );
    expect(includeXml).toMatch(/<SUBC>I<\/SUBC>/);
    const includeSource = await readFile(
      join(workspace, 'src/feature/zdemo_incl_01.prog.abap'),
      'utf8',
    );
    expect(includeSource).toBe('source incl-after\n');
    // The standalone include's inventory resolution keeps the include's own
    // name, folded to the main type: R3TR/PROG/ZDEMO_INCL_01 — never the
    // context main program.
    expect(result.inventoryResolutions?.[1]).toMatchObject({
      outcome: 'resolved',
      repositoryObject: {
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZDEMO_INCL_01',
      },
    });
  });

  it('dedupes identical explicit subtypes for one canonical object', async () => {
    const workspace = await root();
    const ports = includeDependencies(() =>
      multiEntryIncludeManifest(
        ['PROG/I', 'PROG/I'],
        version('before'),
        version('after'),
      ),
    );
    const flow = createAdtFlowService(ports);

    const result = await flow.checkout({
      root: workspace,
      transports: ['DEVK900101'],
      config: includeConfig,
    });

    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject.mock.calls[0]?.[0]).toMatchObject({
      adtType: 'PROG/I',
      canonical: 'R3TR/PROG/ZDEMO_INCL_01',
    });
    expect(result.changed).toContain('src/zdemo_incl_01.prog.abap');
  });

  it('raises the public conflict contract for manifest-carried subtype evidence', async () => {
    const workspace = await root();
    const ports = includeDependencies(() => {
      const template = multiEntryIncludeManifest(
        ['PROG'],
        undefined,
        undefined,
      );
      const entry = template.entries[0]!;
      return {
        ...template,
        entries: [
          {
            ...entry,
            changeKind: 'ambiguous' as const,
            exact: false,
            diagnostic: {
              code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT' as const,
              message:
                'Transport evidence resolves one repository object to conflicting explicit subtypes.',
              details: {
                object: 'R3TR/PROG/ZDEMO_INCL_01',
                subtypes: ['PROG/I', 'PROG/P'] as const,
              },
            },
          },
        ],
      };
    });
    const flow = createAdtFlowService(ports);

    for (const partial of [false, true] as const) {
      const failure = await flow
        .checkout({
          root: workspace,
          transports: ['DEVK900101'],
          config: includeConfig,
          partial,
        })
        .catch((error: unknown) => error);

      if (!isFlowManifestSubtypeConflictError(failure)) {
        throw new Error('Expected a public manifest subtype-conflict error.');
      }
      expect(failure.details).toEqual({
        diagnostic: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
        object: 'R3TR/PROG/ZDEMO_INCL_01',
        subtypes: ['PROG/I', 'PROG/P'],
      });
    }
    expect(ports.loadObject).not.toHaveBeenCalled();
    expect(ports.readSource).not.toHaveBeenCalled();
    expect(
      (await readdir(workspace)).filter((entry) => entry !== '.adt'),
    ).toEqual([]);
    expect(await readdir(join(workspace, '.adt'))).toEqual([]);
  });

  it('fails closed before package filtering when conflict evidence has no package', async () => {
    const packageFilteredConfig = {
      ...includeConfig,
      include: {
        ...includeConfig.include,
        packages: ['ZOTHER'],
      },
    };

    for (const mode of [
      'checkout',
      'partial',
      'indexOnInexact',
      'index',
    ] as const) {
      const workspace = await root();
      const ports = includeDependencies(() => {
        const template = multiEntryIncludeManifest(
          ['PROG'],
          undefined,
          undefined,
        );
        const entry = template.entries[0]!;
        return {
          ...template,
          entries: [
            {
              ...entry,
              object: {
                pgmid: entry.object.pgmid,
                type: entry.object.type,
                name: entry.object.name,
              },
              changeKind: 'ambiguous' as const,
              exact: false,
              diagnostic: {
                code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT' as const,
                message:
                  'Transport evidence resolves one repository object to conflicting explicit subtypes.',
                details: {
                  object: 'R3TR/PROG/ZDEMO_INCL_01',
                  subtypes: ['PROG/I', 'PROG/P'] as const,
                },
              },
            },
          ],
        };
      });
      const flow = createAdtFlowService(ports);

      const input = {
        root: workspace,
        transports: ['DEVK900101'],
        config: packageFilteredConfig,
      };
      const failure = await (
        mode === 'index'
          ? flow.index(input)
          : flow.checkout({
              ...input,
              partial: mode === 'partial',
              indexOnInexact: mode === 'indexOnInexact',
            })
      ).catch((error: unknown) => error);

      if (!isFlowManifestSubtypeConflictError(failure)) {
        throw new Error(
          `Expected a public manifest subtype-conflict error in ${mode} mode.`,
        );
      }
      expect(failure.details).toEqual({
        diagnostic: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
        object: 'R3TR/PROG/ZDEMO_INCL_01',
        subtypes: ['PROG/I', 'PROG/P'],
      });
      expect(ports.loadObject).not.toHaveBeenCalled();
      expect(ports.readSource).not.toHaveBeenCalled();
      expect(
        (await readdir(workspace)).filter((entry) => entry !== '.adt'),
      ).toEqual([]);
      expect(await readdir(join(workspace, '.adt'))).toEqual([]);
    }
  });

  it('rejects conflicting explicit subtypes regardless of entry order', async () => {
    for (const types of [
      ['PROG/P', 'PROG/I'] as const,
      ['PROG/I', 'PROG/P'] as const,
    ]) {
      const workspace = await root();
      const ports = includeDependencies(() =>
        multiEntryIncludeManifest(
          [...types],
          version('before'),
          version('after'),
        ),
      );
      const flow = createAdtFlowService(ports);

      // One canonical materializes one object, so contradictory explicit
      // subtypes fail loudly in both orders; the reported subtypes are
      // sorted so even the public diagnostic details are order-independent.
      const failure = await flow
        .checkout({
          root: workspace,
          transports: ['DEVK900101'],
          config: includeConfig,
        })
        .catch((error: unknown) => error);

      if (!isFlowManifestSubtypeConflictError(failure)) {
        throw new Error('Expected a public manifest subtype-conflict error.');
      }
      expect(failure).toMatchObject({
        code: 'invalid_input',
        message: 'Manifest entries disagree on the ADT subtype for one object.',
      });
      expect(failure.details).toEqual({
        diagnostic: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
        object: 'R3TR/PROG/ZDEMO_INCL_01',
        subtypes: ['PROG/I', 'PROG/P'],
      });
      expect(ports.loadObject).not.toHaveBeenCalled();
      expect(ports.readSource).not.toHaveBeenCalled();
      expect(
        (await readdir(workspace)).filter((entry) => entry !== '.adt'),
      ).toEqual([]);
      expect(await readdir(join(workspace, '.adt'))).toEqual([]);
    }
  });
});
