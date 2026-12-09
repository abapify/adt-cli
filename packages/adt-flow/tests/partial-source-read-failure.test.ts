import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import {
  SourceHistoryProtocolError,
  type SourceVersionRef,
} from '@abapify/adt-client';
import type { FormatPlugin } from '@abapify/adt-plugin';
import {
  AdtFlowError,
  assessFlowCheckoutCoverage,
  createAdtFlowService,
  createFlowCheckoutReport,
  type FlowCheckoutDependencies,
  type FlowObjectIdentity,
  type FlowObjectModel,
} from '../src';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'adt-flow-partial-source-'));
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

const TRANSPORT = 'DEVK900201';

function progEntry(
  headVersionId = 'prog-head',
): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_REPORT',
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: 'main' },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: version('prog-base'),
    head: version(headVersionId),
  };
}

function classEntry(
  componentId: string,
  headVersionId: string,
): TransportSourceManifest['entries'][number] {
  return {
    object: {
      pgmid: 'R3TR',
      type: 'CLAS',
      name: 'ZDEMO_CLASS',
      packageName: 'ZROOT_FEATURE',
    },
    component: { id: componentId },
    sourceTransport: TRANSPORT,
    changeKind: 'modified',
    exact: true,
    base: version('class-base'),
    head: version(headVersionId),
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

/** PROG and CLAS fixture format materializing main and extra components. */
function fixtureFormat(): FormatPlugin {
  return {
    id: 'abapgit',
    description: 'source-read failure fixture',
    supportedTypes: ['PROG', 'CLAS'],
    getHandler: () => undefined,
    parseFilename(filename) {
      const clas =
        /^(?<name>[^.]+)\.clas\.(?<extension>[a-z_]+\.abap|abap|xml)$/.exec(
          filename,
        );
      if (clas?.groups) {
        return {
          name: (clas.groups['name'] ?? '').toUpperCase(),
          type: 'CLAS',
          extension: clas.groups['extension'] ?? '',
        };
      }
      const progTextPool =
        /^(?<name>[^.]+)\.prog\.(?<suffix>texts|selections|headings)\.(?<language>[a-z]{2})\.properties$/.exec(
          filename,
        );
      if (progTextPool?.groups) {
        return {
          name: (progTextPool.groups['name'] ?? '').toUpperCase(),
          type: 'PROG',
          extension: 'properties',
          suffix: `${progTextPool.groups['suffix']}.${progTextPool.groups['language']}`,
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
        (input.object as { name?: unknown }).name ?? '',
      ).toLowerCase();
      const kind = input.objectType === 'CLAS' ? 'clas' : 'prog';
      return {
        files: Object.entries(input.sources ?? {})
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([component, content]) => ({
            path:
              component === 'main'
                ? `src/feature/${objectName}.${kind}.abap`
                : `src/feature/${objectName}.clas.${component}.abap`,
            content: content ?? '',
            role: 'source' as const,
            sourceComponent: component,
          })),
      };
    },
  };
}

const flowConfig = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
};

/** Mirrors the enriched immutable-source retrieval failure. */
function sourceReadFailure(
  diagnostic: 'SOURCE_VERSION_READ_FAILED' | 'SOURCE_VERSION_TOO_LARGE',
): AdtFlowError {
  return new AdtFlowError(
    'sap_operation_failed',
    'SAP ADT immutable source retrieval failed (code=ECONNRESET).',
    { diagnostic, versionId: 'prog-head' },
  );
}

interface PortsInput {
  readSource?: TestPorts['readSource'];
}

interface TestPorts extends FlowCheckoutDependencies {
  readSource: Mock<
    (
      selected: SourceVersionRef,
      maxBytes: number,
      context?: { object?: string; component?: string },
    ) => Promise<string>
  >;
  loadObject: Mock<(identity: FlowObjectIdentity) => Promise<FlowObjectModel>>;
  setNextManifest: (next: TransportSourceManifest) => void;
}

function dependencies(input: PortsInput = {}): TestPorts {
  let current = manifest([progEntry()]);
  return {
    format: fixtureFormat(),
    buildManifest: vi.fn(async () => current),
    readSource:
      input.readSource ??
      vi.fn(
        async (
          selected: SourceVersionRef,
          _maxBytes: number,
          _context?: { object?: string; component?: string },
        ) => `source ${selected.id}\n`,
      ),
    loadObject: vi.fn(async (identity: FlowObjectIdentity) => ({
      object: { name: identity.name },
      packagePath: ['ZROOT', 'ZROOT_FEATURE'],
    })),
    setNextManifest(next: TransportSourceManifest) {
      current = next;
    },
  };
}

describe('partial checkout with a failed immutable source read', () => {
  it('records a source-read failure as an omitted gap under --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw sourceReadFailure('SOURCE_VERSION_READ_FAILED');
      }),
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: flowConfig,
      partial: true,
    });

    expect(result.changed).toEqual([]);
    expect(result.skipped).toEqual([
      {
        object: 'PROG/ZDEMO_REPORT',
        component: 'main',
        diagnostic: 'SOURCE_VERSION_READ_FAILED',
        sourceTransport: TRANSPORT,
        stage: 'source',
      },
    ]);
    expect(ports.readSource).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { object: 'R3TR/PROG/ZDEMO_REPORT', component: 'main' },
    );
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
          diagnostic: 'SOURCE_VERSION_READ_FAILED',
          sourceTransport: TRANSPORT,
        },
      ],
    });
    const transport = JSON.parse(
      await readFile(join(workspace, `.adt/tr/${TRANSPORT}.json`), 'utf8'),
    );
    expect(transport.incomplete).toBe(true);
  });

  it('records SOURCE_VERSION_TOO_LARGE for size-cap read failures', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw sourceReadFailure('SOURCE_VERSION_TOO_LARGE');
      }),
    });

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: flowConfig,
      partial: true,
    });

    expect(result.skipped).toEqual([
      {
        object: 'PROG/ZDEMO_REPORT',
        component: 'main',
        diagnostic: 'SOURCE_VERSION_TOO_LARGE',
        sourceTransport: TRANSPORT,
        stage: 'source',
      },
    ]);
    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zdemo_report.prog.adt.json'),
        'utf8',
      ),
    );
    expect(omitted.omissions).toEqual([
      {
        component: 'main',
        diagnostic: 'SOURCE_VERSION_TOO_LARGE',
        sourceTransport: TRANSPORT,
      },
    ]);
  });

  it('still fails closed for a source-read failure without --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw sourceReadFailure('SOURCE_VERSION_READ_FAILED');
      }),
    });

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: flowConfig,
      }),
    ).rejects.toMatchObject({
      name: 'AdtFlowError',
      code: 'sap_operation_failed',
      message: 'SAP ADT immutable source retrieval failed (code=ECONNRESET).',
      details: {
        diagnostic: 'SOURCE_VERSION_READ_FAILED',
        versionId: 'prog-head',
      },
    });
  });

  it('keeps previously materialized files when a source read fails', async () => {
    const workspace = await root();
    const ports = dependencies();
    const service = createAdtFlowService(ports);

    await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: flowConfig,
      partial: true,
    });
    const sourceFile = join(workspace, 'src/feature/zdemo_report.prog.abap');
    await expect(readFile(sourceFile, 'utf8')).resolves.toBe(
      'source prog-head\n',
    );

    // A new head version forces a fresh source read, which now fails.
    ports.setNextManifest(manifest([progEntry('prog-head-2')]));
    ports.readSource.mockImplementation(async () => {
      throw sourceReadFailure('SOURCE_VERSION_READ_FAILED');
    });

    const result = await service.checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: flowConfig,
      partial: true,
    });

    // The present descriptor stays the authoritative file map: the omitted
    // group must not hand its previously owned files to repository planning
    // as removal candidates.
    await expect(readFile(sourceFile, 'utf8')).resolves.toBe(
      'source prog-head\n',
    );
    expect(result.skipped).toEqual([
      {
        object: 'PROG/ZDEMO_REPORT',
        component: 'main',
        diagnostic: 'SOURCE_VERSION_READ_FAILED',
        sourceTransport: TRANSPORT,
        stage: 'source',
      },
    ]);
    const descriptor = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/PROG/zdemo_report.prog.adt.json'),
        'utf8',
      ),
    );
    expect(descriptor.state).toBe('present');
    expect(descriptor.ownedFiles).toEqual([
      expect.objectContaining({ path: 'src/feature/zdemo_report.prog.abap' }),
    ]);
  });

  it('does not report a source-read omitted added object as absent in base mode', async () => {
    const workspace = await root();
    const addedEntry: TransportSourceManifest['entries'][number] = {
      ...progEntry(),
      changeKind: 'added',
    };
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw sourceReadFailure('SOURCE_VERSION_READ_FAILED');
      }),
    });
    ports.setNextManifest(manifest([addedEntry]));

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: flowConfig,
      mode: 'base',
      partial: true,
    });

    expect(result.skipped).toEqual([
      {
        object: 'PROG/ZDEMO_REPORT',
        component: 'main',
        diagnostic: 'SOURCE_VERSION_READ_FAILED',
        sourceTransport: TRANSPORT,
        stage: 'source',
      },
    ]);
    expect(result.absentObjects).toEqual([]);
  });

  it('fails closed for an unenriched read error even under --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw new Error('unexpected adapter crash');
      }),
    });

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: flowConfig,
        partial: true,
      }),
    ).rejects.toThrow('unexpected adapter crash');
  });

  it('fails closed for an execution abort even under --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw Object.assign(new Error('operation aborted'), {
          name: 'AbortError',
        });
      }),
    });

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: flowConfig,
        partial: true,
      }),
    ).rejects.toMatchObject({
      name: 'AbortError',
      message: 'operation aborted',
    });

    // Cancellation must never persist an omitted descriptor.
    await expect(
      readFile(
        join(workspace, '.adt/objects/PROG/zdemo_report.prog.adt.json'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('fails closed for an unsafe-URI protocol error even under --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw new SourceHistoryProtocolError(
          'SOURCE_HISTORY_URI_UNSAFE',
          'Source URI escaped the ADT prefix.',
        );
      }),
    });

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: flowConfig,
        partial: true,
      }),
    ).rejects.toMatchObject({
      name: 'SourceHistoryProtocolError',
      code: 'SOURCE_HISTORY_URI_UNSAFE',
    });

    await expect(
      readFile(
        join(workspace, '.adt/objects/PROG/zdemo_report.prog.adt.json'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('fails closed for an invalid-argument RangeError even under --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw new RangeError('maxBytes must be a non-negative safe integer.');
      }),
    });

    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: flowConfig,
        partial: true,
      }),
    ).rejects.toMatchObject({
      name: 'RangeError',
      message: 'maxBytes must be a non-negative safe integer.',
    });

    await expect(
      readFile(
        join(workspace, '.adt/objects/PROG/zdemo_report.prog.adt.json'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('omits every component row when one component source read fails under --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(
        async (
          selected: SourceVersionRef,
          _maxBytes: number,
          context?: { object?: string; component?: string },
        ) => {
          if (context?.component === 'implementations') {
            throw sourceReadFailure('SOURCE_VERSION_READ_FAILED');
          }
          return `source ${selected.id}\n`;
        },
      ),
    });
    ports.setNextManifest(
      manifest([
        classEntry('main', 'class-head-main'),
        classEntry('implementations', 'class-head-impl'),
      ]),
    );

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: flowConfig,
      partial: true,
    });

    expect(ports.readSource).toHaveBeenCalledTimes(2);
    expect(result.changed).toEqual([]);
    // One failed component read degrades the whole group: every selected
    // row is recorded with the same stage and diagnostic (selections are
    // ordered by component id).
    expect(result.skipped).toEqual([
      {
        object: 'CLAS/ZDEMO_CLASS',
        component: 'implementations',
        diagnostic: 'SOURCE_VERSION_READ_FAILED',
        sourceTransport: TRANSPORT,
        stage: 'source',
      },
      {
        object: 'CLAS/ZDEMO_CLASS',
        component: 'main',
        diagnostic: 'SOURCE_VERSION_READ_FAILED',
        sourceTransport: TRANSPORT,
        stage: 'source',
      },
    ]);
    const omitted = JSON.parse(
      await readFile(
        join(workspace, '.adt/objects/CLAS/zdemo_class.clas.adt.json'),
        'utf8',
      ),
    );
    expect(omitted).toMatchObject({
      state: 'omitted',
      identity: { canonical: 'R3TR/CLAS/ZDEMO_CLASS' },
      ownedFiles: [],
      selections: [],
      omissions: [
        {
          component: 'implementations',
          diagnostic: 'SOURCE_VERSION_READ_FAILED',
          sourceTransport: TRANSPORT,
        },
        {
          component: 'main',
          diagnostic: 'SOURCE_VERSION_READ_FAILED',
          sourceTransport: TRANSPORT,
        },
      ],
    });

    // The partial report carries the omissions with their stage, and the
    // coverage assessment classifies them as report omissions (the parsed
    // assessment model keeps the typed row fields only).
    const report = createFlowCheckoutReport(result);
    expect(report.skipped).toEqual(result.skipped);
    const assessment = assessFlowCheckoutCoverage({
      report,
      descriptors: [],
      fileEvidence: new Map(),
    });
    expect(assessment.status).toBe('partial');
    if (assessment.status === 'unknown') {
      throw new Error('The checkout report must assess as partial.');
    }
    expect(assessment.omissions).toHaveLength(2);
    expect(assessment.omissions).toEqual(
      expect.arrayContaining([
        {
          object: 'CLAS/ZDEMO_CLASS',
          component: 'implementations',
          diagnostic: 'SOURCE_VERSION_READ_FAILED',
          sourceTransport: TRANSPORT,
        },
        {
          object: 'CLAS/ZDEMO_CLASS',
          component: 'main',
          diagnostic: 'SOURCE_VERSION_READ_FAILED',
          sourceTransport: TRANSPORT,
        },
      ]),
    );
  });

  it('fails closed when a concurrent abort accompanies a recoverable read failure', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(
        async (
          _selected: SourceVersionRef,
          _maxBytes: number,
          context?: { object?: string; component?: string },
        ) => {
          if (context?.component === 'implementations') {
            throw sourceReadFailure('SOURCE_VERSION_READ_FAILED');
          }
          throw Object.assign(new Error('operation aborted'), {
            name: 'AbortError',
          });
        },
      ),
    });
    ports.setNextManifest(
      manifest([
        classEntry('main', 'class-head-main'),
        classEntry('implementations', 'class-head-impl'),
      ]),
    );

    // A recoverable read failure must never mask a concurrent fail-closed
    // error: cancellation surfaces as cancellation, never as an omission.
    await expect(
      createAdtFlowService(ports).checkout({
        root: workspace,
        transports: [TRANSPORT],
        config: flowConfig,
        partial: true,
      }),
    ).rejects.toMatchObject({
      name: 'AbortError',
      message: 'operation aborted',
    });

    // Cancellation must never persist an omitted descriptor.
    await expect(
      readFile(
        join(workspace, '.adt/objects/CLAS/zdemo_class.clas.adt.json'),
        'utf8',
      ),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps the orphaned AFF text-pool family when the program read fails under --partial', async () => {
    const workspace = await root();
    const ports = dependencies({
      readSource: vi.fn(async () => {
        throw sourceReadFailure('SOURCE_VERSION_READ_FAILED');
      }),
    });

    // Seed: an AFF-era PROG/PX descriptor owning a text-pool properties
    // file, as an earlier AFF checkout would have left the workspace.
    const orphanContent = 'TEXT pool content\n';
    const orphanPath = 'src/feature/zdemo_report.prog.texts.en.properties';
    await mkdir(join(workspace, 'src/feature'), { recursive: true });
    await writeFile(join(workspace, orphanPath), orphanContent);
    await mkdir(join(workspace, '.adt/objects/PROG%2FPX'), {
      recursive: true,
    });
    await writeFile(
      join(workspace, '.adt/objects/PROG%2FPX/zdemo_report.prog%2fpx.adt.json'),
      JSON.stringify({
        schemaVersion: 1,
        formatVersion: 1,
        identity: {
          canonical: 'R3TR/PROG/PX/ZDEMO_REPORT',
          pgmid: 'R3TR',
          type: 'PROG/PX',
          name: 'ZDEMO_REPORT',
        },
        state: 'present',
        packagePath: ['ZROOT', 'ZROOT_FEATURE'],
        selections: [
          {
            component: 'texts.en',
            versionId: 'px-head',
            sourceUri: '/sap/bc/adt/source/px-head',
          },
        ],
        ownedFiles: [
          {
            path: orphanPath,
            hash: createHash('sha256').update(orphanContent).digest('hex'),
            role: 'source',
            sourceComponent: 'texts.en',
          },
        ],
        configDigest: 'a'.repeat(64),
        formatDigest: 'b'.repeat(64),
      }),
    );

    const result = await createAdtFlowService(ports).checkout({
      root: workspace,
      transports: [TRANSPORT],
      config: flowConfig,
      partial: true,
    });

    // The failed program read is recorded as an omission ...
    expect(result.skipped).toEqual([
      {
        object: 'PROG/ZDEMO_REPORT',
        component: 'main',
        diagnostic: 'SOURCE_VERSION_READ_FAILED',
        sourceTransport: TRANSPORT,
        stage: 'source',
      },
    ]);

    // ... and the orphaned AFF family survives: a failed source read kept
    // the previous object, so no replacement exists to fold the family
    // into and the tombstone must not fire.
    const orphanDescriptor = JSON.parse(
      await readFile(
        join(
          workspace,
          '.adt/objects/PROG%2FPX/zdemo_report.prog%2fpx.adt.json',
        ),
        'utf8',
      ),
    );
    expect(orphanDescriptor).toMatchObject({
      state: 'present',
      identity: { canonical: 'R3TR/PROG/PX/ZDEMO_REPORT' },
    });
    await expect(readFile(join(workspace, orphanPath), 'utf8')).resolves.toBe(
      orphanContent,
    );
  });
});
