import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import type { SourceVersionRef } from '@abapify/adt-client';
import {
  FormatMaterializationError,
  type FormatPlugin,
} from '@abapify/adt-plugin';
import {
  createAdtFlowService,
  type FlowCheckoutDependencies,
  type FlowObjectIdentity,
} from '../src';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'adt-flow-partial-format-'));
  roots.push(value);
  return value;
}

function version(id: string): SourceVersionRef {
  return {
    id,
    ordinal: 0,
    sourceUri: `/sap/bc/adt/source/${id}`,
    transports: [],
  };
}

const TRANSPORT = 'DEVK900101';

const FIXTURE_PROG_TEXTPOOL_ERROR =
  'The PROG handler of this fixture format cannot serialize text-pool components.';

const FIXTURE_INTF_ERROR =
  'The INTF handler of this fixture format is not implemented at all.';

function formatUnsupportedError(message: string): FormatMaterializationError {
  return new FormatMaterializationError(
    'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    message,
  );
}

function materializationUnsupportedError(
  message: string,
): FormatMaterializationError {
  return new FormatMaterializationError(
    'FORMAT_MATERIALIZATION_UNSUPPORTED',
    message,
  );
}

/**
 * Mirrors a format plugin whose PROG handler materializes main source only:
 * text-pool components and TABL fail closed with
 * FORMAT_SOURCE_COMPONENT_UNSUPPORTED unless the AFF output option is set.
 * The flow folds LIMU/REPT leaves into the owning PROG group, so the
 * limitation surfaces through the folded group's materialization.
 */
function legacyFormat(): FormatPlugin {
  return {
    id: 'abapgit',
    description: 'legacy abapgit fixture',
    supportedTypes: ['PROG', 'PROG/PX', 'TABL', 'INTF'],
    getHandler: () => undefined,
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
      if (prog?.groups) {
        return {
          name: (prog.groups['name'] ?? '').toUpperCase(),
          type: 'PROG',
          extension: prog.groups['extension'] ?? '',
        };
      }
      const tabl = /^(?<name>[^.]+)\.tabl\.(?<extension>xml)$/.exec(filename);
      return tabl?.groups
        ? {
            name: (tabl.groups['name'] ?? '').toUpperCase(),
            type: 'TABL',
            extension: tabl.groups['extension'] ?? '',
          }
        : undefined;
    },
    async materialize(input) {
      const objectName = String(
        (input.object as { name?: unknown }).name ?? '',
      ).toLowerCase();
      if (input.objectType === 'PROG/PX') {
        if (input.formatOptions?.['format'] !== 'aff') {
          throw formatUnsupportedError(FIXTURE_PROG_TEXTPOOL_ERROR);
        }
        const sources = input.sources ?? {};
        return {
          files: Object.entries(sources)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([component, content]) => ({
              path: `src/feature/${objectName}.prog.${component === 'symbols' ? 'texts' : component}.en.properties`,
              content: content ?? '',
              role: 'source' as const,
              sourceComponent: component,
            })),
        };
      }
      if (input.objectType === 'TABL') {
        if (input.formatOptions?.['format'] !== 'aff') {
          throw formatUnsupportedError(
            'DDIC table components are intentionally unvalidated by this fixture format.',
          );
        }
        return {
          files: [
            {
              path: `src/feature/${objectName}.tabl.xml`,
              content: input.sources?.['main'] ?? '',
              role: 'source',
              sourceComponent: 'main',
            },
          ],
        };
      }
      if (input.objectType === 'INTF') {
        throw materializationUnsupportedError(FIXTURE_INTF_ERROR);
      }
      if (input.objectType === 'PROG') {
        const textPoolComponent = Object.keys(input.sources ?? {}).find(
          (key) =>
            key === 'symbols' || key === 'selections' || key === 'headings',
        );
        if (textPoolComponent !== undefined) {
          throw formatUnsupportedError(FIXTURE_PROG_TEXTPOOL_ERROR);
        }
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

const legacyConfig = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
};

const affConfig = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix', format: 'aff' } },
};

function dependencies(
  current: () => TransportSourceManifest,
): FlowCheckoutDependencies & {
  readSource: ReturnType<typeof vi.fn>;
  loadObject: ReturnType<typeof vi.fn>;
} {
  return {
    format: legacyFormat(),
    buildManifest: vi.fn(async () => current()),
    readSource: vi.fn(
      async (selected: SourceVersionRef) => `source ${selected.id}\n`,
    ),
    loadObject: vi.fn(async (identity: FlowObjectIdentity) => ({
      object: { name: identity.name },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    })),
  };
}

function textPoolEntry(): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'LIMU',
      type: 'REPT',
      name: 'ZDEMO_REPORT',
      packageName: 'ZROOT_FEATURE',
    },
    repositoryObject: {
      pgmid: 'R3TR',
      type: 'PROG/PX',
      name: 'ZDEMO_REPORT',
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'symbols' },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: version('px-base'),
    head: version('px-head'),
  };
}

function progEntry(
  name = 'ZDEMO_REPORT',
): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'R3TR',
      type: 'PROG',
      name,
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'main' },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: version('prog-base'),
    head: version('prog-head'),
  };
}

function tableEntry(): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'R3TR',
      type: 'TABL',
      name: 'ZDEMO_TABLE',
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'main' },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: version('tabl-base'),
    head: version('tabl-head'),
  };
}

function intfEntry(): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'R3TR',
      type: 'INTF',
      name: 'ZDEMO_INTERFACE',
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'main' },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: version('intf-base'),
    head: version('intf-head'),
  };
}

function manifest(
  entries: TransportSourceManifest['entries'],
): TransportSourceManifest {
  return {
    requestedTransports: [TRANSPORT],
    scopeTransports: [TRANSPORT],
    inventory: [],
    entries,
  };
}

describe('partial checkout with FORMAT_SOURCE_COMPONENT_UNSUPPORTED', () => {
  it('records folded text-pool rows as omitted partial gaps when the format cannot serialize them', async () => {
    const workspace = await root();
    const current = manifest([textPoolEntry(), progEntry()]);
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      partial: true,
    });

    // The REPT leaf folds into the owning program group in legacy abapgit
    // mode; a deterministic format limitation omits the group's rows together.
    expect(result.changed).toEqual([]);
    expect(result.skipped).toEqual([
      {
        object: 'PROG/ZDEMO_REPORT',
        component: 'main',
        diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
      {
        object: 'REPT/ZDEMO_REPORT',
        component: 'symbols',
        diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
    expect(ports.loadObject.mock.calls[0]?.[0].canonical).toBe(
      'R3TR/PROG/ZDEMO_REPORT',
    );
    expect(ports.readSource).toHaveBeenCalledTimes(2);
    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zdemo_report.prog.adt.json'),
        'utf8',
      ),
    );
    expect(omitted).toMatchObject({
      state: 'omitted',
      identity: { canonical: 'R3TR/PROG/ZDEMO_REPORT' },
      ownedFiles: [],
      selections: [],
      omissions: [
        {
          component: 'main',
          diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
          sourceTransport: TRANSPORT,
        },
        {
          component: 'symbols',
          diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
          sourceTransport: TRANSPORT,
        },
      ],
    });
    const transport = JSON.parse(
      await readFile(join(workspace, `.adt/tr/${TRANSPORT}.json`), 'utf8'),
    );
    expect(transport.incomplete).toBe(true);
    expect(transport.objects).toEqual([
      '.adt/objects/PROG/zdemo_report.prog.adt.json',
    ]);
  });

  it('still fails closed for a text-pool component the format cannot serialize without --partial', async () => {
    const workspace = await root();
    const current = manifest([textPoolEntry(), progEntry()]);
    const ports = dependencies(() => current);

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: legacyConfig,
      }),
    ).rejects.toMatchObject({
      name: 'FormatMaterializationError',
      code: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
      message: FIXTURE_PROG_TEXTPOOL_ERROR,
    });
    // The folded group attempted materialization once: the contract stayed
    // fail-closed.
    expect(ports.loadObject).toHaveBeenCalledTimes(1);
  });

  it('records a general FORMAT_SOURCE_COMPONENT_UNSUPPORTED failure as an omission under --partial', async () => {
    const workspace = await root();
    const current = manifest([tableEntry(), progEntry()]);
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      partial: true,
    });

    expect(result.changed).toEqual(['src/feature/zdemo_report.prog.abap']);
    expect(result.skipped).toEqual([
      {
        object: 'TABL/ZDEMO_TABLE',
        component: 'main',
        diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
    ]);
    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/TABL/zdemo_table.tabl.adt.json'),
        'utf8',
      ),
    );
    expect(omitted).toMatchObject({
      state: 'omitted',
      identity: { canonical: 'R3TR/TABL/ZDEMO_TABLE' },
      omissions: [
        {
          component: 'main',
          diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
          sourceTransport: TRANSPORT,
        },
      ],
    });
    const transport = JSON.parse(
      await readFile(join(workspace, `.adt/tr/${TRANSPORT}.json`), 'utf8'),
    );
    expect(transport.incomplete).toBe(true);
  });

  it('materializes PROG/PX text pools normally under --partial with the AFF option', async () => {
    const workspace = await root();
    const current = manifest([textPoolEntry(), progEntry()]);
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
      partial: true,
    });

    expect(result.skipped).toEqual([]);
    expect(result.changed).toEqual([
      'src/feature/zdemo_report.prog.abap',
      'src/feature/zdemo_report.prog.texts.en.properties',
    ]);
    await expect(
      readFile(
        join(workspace, 'src/feature/zdemo_report.prog.texts.en.properties'),
        'utf8',
      ),
    ).resolves.toBe('source px-head\n');
    const transport = JSON.parse(
      await readFile(join(workspace, `.adt/tr/${TRANSPORT}.json`), 'utf8'),
    );
    expect(transport.incomplete).toBeUndefined();
  });

  it('keeps previously owned files when a materialized object turns format-unsupported', async () => {
    const workspace = await root();
    const ports = dependencies(() => manifest([tableEntry()]));
    const service = createAdtFlowService(ports);

    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: affConfig,
      partial: true,
    });
    const tableFile = join(workspace, 'src/feature/zdemo_table.tabl.xml');
    await expect(readFile(tableFile, 'utf8')).resolves.toBe(
      'source tabl-head\n',
    );

    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      partial: true,
    });
    // The present descriptor stays the authoritative file map: the omitted
    // group must not hand its previously owned files to repository planning
    // as removal candidates.
    await expect(readFile(tableFile, 'utf8')).resolves.toBe(
      'source tabl-head\n',
    );
    expect(result.skipped).toEqual([
      {
        object: 'TABL/ZDEMO_TABLE',
        component: 'main',
        diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
    ]);
  });

  it('reports only materialized rows as format-unsupported skips when deletions share the group', async () => {
    const workspace = await root();
    const deletedField: TransportSourceManifest['entries'][number] = {
      object: {
        pgmid: 'R3TR',
        type: 'TABL',
        name: 'ZDEMO_TABLE',
        packageName: 'ZROOT_FEATURE',
      },
      component: { id: 'field' },
      sourceTransport: TRANSPORT,
      changeKind: 'deleted',
      exact: true,
    };
    const current = manifest([tableEntry(), deletedField]);
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      partial: true,
    });

    // The deleted row never reached the formatter, so it must not be
    // reported as a format-unsupported omission.
    expect(result.skipped).toEqual([
      {
        object: 'TABL/ZDEMO_TABLE',
        component: 'main',
        diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
    ]);
  });

  it('does not report a format-unsupported added object as absent in base mode', async () => {
    const workspace = await root();
    // The manifest builder emits added rows without a base boundary; the
    // schema still permits one. The classification must treat the recorded
    // format omission as reported rather than calling the object absent.
    const addedTable: TransportSourceManifest['entries'][number] = {
      ...tableEntry(),
      changeKind: 'added',
    };
    const current = manifest([addedTable]);
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      mode: 'base',
      partial: true,
    });

    expect(result.skipped).toEqual([
      {
        object: 'TABL/ZDEMO_TABLE',
        component: 'main',
        diagnostic: 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
    ]);
    expect(result.absentObjects).toEqual([]);
  });
});

describe('partial checkout with FORMAT_MATERIALIZATION_UNSUPPORTED', () => {
  it('records a FORMAT_MATERIALIZATION_UNSUPPORTED failure as an omission under --partial', async () => {
    const workspace = await root();
    const current = manifest([intfEntry(), progEntry()]);
    const ports = dependencies(() => current);

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: legacyConfig,
      partial: true,
    });

    expect(result.changed).toEqual(['src/feature/zdemo_report.prog.abap']);
    expect(result.skipped).toEqual([
      {
        object: 'INTF/ZDEMO_INTERFACE',
        component: 'main',
        diagnostic: 'FORMAT_MATERIALIZATION_UNSUPPORTED',
        sourceTransport: TRANSPORT,
      },
    ]);
    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/INTF/zdemo_interface.intf.adt.json'),
        'utf8',
      ),
    );
    expect(omitted).toMatchObject({
      state: 'omitted',
      identity: { canonical: 'R3TR/INTF/ZDEMO_INTERFACE' },
      omissions: [
        {
          component: 'main',
          diagnostic: 'FORMAT_MATERIALIZATION_UNSUPPORTED',
          sourceTransport: TRANSPORT,
        },
      ],
    });
    const transport = JSON.parse(
      await readFile(join(workspace, `.adt/tr/${TRANSPORT}.json`), 'utf8'),
    );
    expect(transport.incomplete).toBe(true);
  });

  it('still fails closed for a FORMAT_MATERIALIZATION_UNSUPPORTED failure without --partial', async () => {
    const workspace = await root();
    const current = manifest([intfEntry()]);
    const ports = dependencies(() => current);

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: legacyConfig,
      }),
    ).rejects.toMatchObject({
      name: 'FormatMaterializationError',
      code: 'FORMAT_MATERIALIZATION_UNSUPPORTED',
      message: FIXTURE_INTF_ERROR,
    });
  });
});
