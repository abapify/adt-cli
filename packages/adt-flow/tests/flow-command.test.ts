import { describe, expect, it, vi } from 'vitest';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { AdtClient } from '@abapify/adt-client';
import type {
  CliCommandPlugin,
  CliContext,
  FormatPlugin,
} from '@abapify/adt-plugin';
import { createFlowCommand } from '../src/commands/flow';
import type { AdtFlowService } from '../src/service';
import type { FlowCheckoutResult } from '../src/types';

const format = {
  id: 'abapgit',
  description: 'test',
  supportedTypes: ['CLAS'],
  getHandler: vi.fn(),
} satisfies FormatPlugin;

function leaf(command: CliCommandPlugin): CliCommandPlugin {
  return command.subcommands?.[0]?.subcommands?.[0] as CliCommandPlugin;
}

function indexLeaf(command: CliCommandPlugin): CliCommandPlugin {
  return command.subcommands?.[1]?.subcommands?.[0] as CliCommandPlugin;
}

const emptyCheckoutResult = {
  mode: 'head' as const,
  requestedTransports: ['DEVK900001'],
  scopeTransports: ['DEVK900001'],
  changed: [],
  moved: [],
  removed: [],
  unchanged: [],
  descriptors: [],
  skipped: [],
  sapCalls: { manifest: 1, metadata: 1, source: 1 },
  fastPath: 'none' as const,
} satisfies FlowCheckoutResult;

function makeCheckout(overrides: Partial<FlowCheckoutResult> = {}) {
  return vi.fn<AdtFlowService['checkout']>(async (_input, hooks) => {
    await hooks?.beforeCheckout?.();
    const result = { ...emptyCheckoutResult, ...overrides };
    await hooks?.afterCheckout?.(result);
    return result;
  });
}

function makeIndex() {
  return vi.fn<AdtFlowService['index']>(async () => emptyCheckoutResult);
}

function makeCommand(checkout: AdtFlowService['checkout']) {
  return createFlowCommand({
    getFormat: vi.fn(() => format),
    createService: vi.fn(() => ({ checkout, index: makeIndex() })),
  });
}

function makeContext(root: string): CliContext {
  return {
    cwd: root,
    config: { flow: { format: { id: 'abapgit' } } },
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    getAdtClient: vi.fn(async () => ({}) as AdtClient),
  } satisfies CliContext;
}

async function withTempRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'adt-flow-command-'));
  try {
    return await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe('flow CLI command', () => {
  it('reports an index-only outcome when optional report storage fails', async () => {
    await withTempRoot(async (root) => {
      await mkdir(join(root, 'src'));
      await writeFile(join(root, 'src/previous.abap'), 'previous source');
      const ctx = makeContext(root);
      const result = {
        ...emptyCheckoutResult,
        indexedOnly: true,
        sapCalls: { manifest: 1, metadata: 0, source: 0 },
      };
      const checkout = vi.fn<AdtFlowService['checkout']>(
        async (_input, hooks) => {
          await hooks?.beforeCheckout?.();
          await writeFile(join(root, 'report-parent'), 'storage unavailable');
          await hooks?.afterCheckout?.(result);
          return result;
        },
      );
      await leaf(makeCommand(checkout)).execute?.(
        {
          transport: 'DEVK900001',
          indexOnInexact: true,
          report: 'report-parent/coverage.json',
        },
        ctx,
      );
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining(
          'INVENTORY_REPORT_UNAVAILABLE: index-only succeeded; no sources were materialized',
        ),
      );
      expect(ctx.logger.info).toHaveBeenCalledWith(
        expect.stringContaining(
          'Indexed inventory for DEVK900001; no sources were materialized',
        ),
      );
      expect(ctx.logger.info).not.toHaveBeenCalledWith(
        expect.stringContaining('Checked out'),
      );
      expect(await readFile(join(root, 'src/previous.abap'), 'utf8')).toBe(
        'previous source',
      );
    });
  });

  it('keeps available sources when diagnostic report storage fails after checkout', async () => {
    await withTempRoot(async (root) => {
      const ctx = makeContext(root);
      const checkout = vi.fn<AdtFlowService['checkout']>(
        async (_input, hooks) => {
          await hooks?.beforeCheckout?.();
          await mkdir(join(root, 'src'));
          await writeFile(
            join(root, 'src/available.abap'),
            'REPORT available.',
          );
          await writeFile(join(root, 'report-parent'), 'storage unavailable');
          await hooks?.afterCheckout?.(emptyCheckoutResult);
          return emptyCheckoutResult;
        },
      );
      await leaf(makeCommand(checkout)).execute?.(
        { transport: 'DEVK900001', report: 'report-parent/coverage.json' },
        ctx,
      );
      expect(await readFile(join(root, 'src/available.abap'), 'utf8')).toBe(
        'REPORT available.',
      );
      expect(ctx.logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('INVENTORY_REPORT_UNAVAILABLE'),
      );
      await expect(
        readFile(join(root, 'report-parent/coverage.json'), 'utf8'),
      ).rejects.toMatchObject({ code: 'ENOTDIR' });
    });
  });
  it('exposes an explicit source-free flow index tr hierarchy', async () => {
    const index = makeIndex();
    const command = createFlowCommand({
      getFormat: vi.fn(() => format),
      createService: vi.fn(() => ({ checkout: makeCheckout(), index })),
    });
    const ctx = makeContext('/workspace');

    expect(command.subcommands?.[1]?.name).toBe('index');
    expect(indexLeaf(command).name).toBe('tr');
    await indexLeaf(command).execute?.(
      { transport: 'DEVK900002, DEVK900001' },
      ctx,
    );

    expect(index).toHaveBeenCalledWith({
      root: '/workspace',
      transports: ['DEVK900002', 'DEVK900001'],
      config: ctx.config['flow'],
    });
  });

  it('exposes an explicit flow checkout tr hierarchy and applies base mode', async () => {
    const checkout = vi.fn(async () => ({
      mode: 'base' as const,
      requestedTransports: ['DEVK900001', 'DEVK900002'],
      scopeTransports: ['DEVK900001', 'DEVK900002'],
      changed: ['src/zcl_sample.clas.abap'],
      moved: [],
      removed: [],
      unchanged: [],
      descriptors: [],
      skipped: [
        {
          object: 'TABD/PAYHX01',
          component: 'object',
          diagnostic: 'OBJECT_TYPE_UNSUPPORTED',
        },
      ],
      sapCalls: { manifest: 1, metadata: 1, source: 1 },
      fastPath: 'none' as const,
    }));
    const command = createFlowCommand({
      getFormat: vi.fn(() => format),
      createService: vi.fn(() => ({ checkout, index: makeIndex() })),
    });
    const info = vi.fn();
    const warn = vi.fn();
    const ctx = {
      cwd: '/workspace',
      config: {
        flow: {
          format: { id: 'abapgit' },
          include: { objectTypes: ['CLAS'] },
        },
      },
      logger: { debug: vi.fn(), info, warn, error: vi.fn() },
      getAdtClient: vi.fn(async () => ({}) as AdtClient),
    } satisfies CliContext;

    expect(command.name).toBe('flow');
    expect(command.subcommands?.[0]?.name).toBe('checkout');
    expect(leaf(command).name).toBe('tr');
    await leaf(command).execute?.(
      { transport: 'DEVK900002, DEVK900001', base: true },
      ctx,
    );

    expect(checkout).toHaveBeenCalledWith({
      root: '/workspace',
      transports: ['DEVK900002', 'DEVK900001'],
      mode: 'base',
      partial: false,
      config: ctx.config['flow'],
    });
    expect(info).toHaveBeenCalledWith(
      expect.stringContaining('1 changed, 0 moved, 0 removed'),
    );
    expect(warn).toHaveBeenCalledWith(
      'Skipped object TABD/PAYHX01 (object; OBJECT_TYPE_UNSUPPORTED).',
    );
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('writes structured evidence in full mode and forces inventory verification', async () => {
    await withTempRoot(async (root) => {
      const checkout = makeCheckout({
        inventory: [
          {
            pgmid: 'LIMU',
            type: 'METH',
            name: 'ZCL_SAMPLE=>RUN',
            objFunc: '',
            sourceTransport: 'DEVK900001',
          },
        ],
        inventoryResolutions: [
          {
            outcome: 'resolved',
            object: {
              pgmid: 'LIMU',
              type: 'METH',
              name: 'ZCL_SAMPLE=>RUN',
            },
            sourceTransport: 'DEVK900001',
            repositoryObject: {
              pgmid: 'R3TR',
              type: 'CLAS',
              name: 'ZCL_SAMPLE',
            },
          },
        ],
        absentObjects: ['R3TR/PROG/ZNEW'],
        descriptors: ['.adt/tr/DEVK900001.json'],
      });
      const command = makeCommand(checkout);
      await leaf(command).execute?.(
        { transport: 'DEVK900001', report: '.adt/coverage.json' },
        makeContext(root),
      );
      expect(checkout).toHaveBeenCalledWith(
        expect.objectContaining({ verifyInventory: true, partial: false }),
        expect.objectContaining({
          beforeCheckout: expect.any(Function),
          afterCheckout: expect.any(Function),
        }),
      );
      const report = JSON.parse(
        await readFile(join(root, '.adt/coverage.json'), 'utf8'),
      );
      expect(report).toMatchObject({
        coverageVersion: 1,
        mode: 'head',
        inventory: [expect.objectContaining({ type: 'METH' })],
        inventoryResolutions: [
          expect.objectContaining({
            outcome: 'resolved',
            object: expect.objectContaining({ type: 'METH' }),
            repositoryObject: expect.objectContaining({ type: 'CLAS' }),
          }),
        ],
        descriptors: ['.adt/tr/DEVK900001.json'],
        absentObjects: ['R3TR/PROG/ZNEW'],
        indexedOnly: false,
        skipped: [],
      });
    });
  });

  it('forwards the explicit index-on-inexact opt-in to checkout', async () => {
    const checkout = makeCheckout();
    const command = createFlowCommand({
      getFormat: vi.fn(() => format),
      createService: vi.fn(() => ({ checkout, index: makeIndex() })),
    });
    const ctx = makeContext('/workspace');

    await leaf(command).execute?.(
      { transport: 'DEVK900001', indexOnInexact: true },
      ctx,
    );

    expect(checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        indexOnInexact: true,
      }),
    );
  });

  it('rejects a missing flow config before requesting an ADT client', async () => {
    const getAdtClient = vi.fn(async () => ({}) as AdtClient);
    const command = createFlowCommand();
    const ctx = {
      cwd: '/workspace',
      config: {},
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      },
      getAdtClient,
    } satisfies CliContext;

    await expect(
      leaf(command).execute?.({ transport: 'DEVK900001' }, ctx),
    ).rejects.toMatchObject({ code: 'configuration_invalid' });
    expect(getAdtClient).not.toHaveBeenCalled();
  });

  it('writes a deterministic partial report only after a successful partial checkout', async () => {
    const report = 'tmp/analysis/import-gaps.json';
    const skipped = [
      {
        object: 'CLAS/ZCL_INEXACT',
        component: 'main',
        diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
        sourceTransport: 'DEVK900001',
      },
    ];
    const checkout = makeCheckout({
      changed: ['src/zcl_sample.clas.abap'],
      skipped,
    });
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      const ctx = makeContext(root);
      await leaf(command).execute?.(
        { transport: 'DEVK900001', partial: true, partialReport: report },
        ctx,
      );

      expect(checkout).toHaveBeenCalledWith(
        expect.objectContaining({ partial: true }),
        expect.objectContaining({
          beforeCheckout: expect.any(Function),
          afterCheckout: expect.any(Function),
        }),
      );
      expect(JSON.parse(await readFile(join(root, report), 'utf8'))).toEqual({
        schemaVersion: 1,
        requestedTransports: ['DEVK900001'],
        skipped,
      });
    });
  });

  it('rejects --partial-report targeting the checkout root directory', async () => {
    const checkout = makeCheckout();
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      const ctx = makeContext(root);
      await expect(
        leaf(command).execute?.(
          { transport: 'DEVK900001', partial: true, partialReport: '.' },
          ctx,
        ),
      ).rejects.toMatchObject({ code: 'invalid_input' });
      expect(checkout).not.toHaveBeenCalled();
    });
  });

  it('rejects identical --partial-report and --report paths before checkout', async () => {
    const checkout = makeCheckout();
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      await expect(
        leaf(command).execute?.(
          {
            transport: 'DEVK900001',
            partial: true,
            partialReport: '.adt/coverage.json',
            report: '.adt/coverage.json',
          },
          makeContext(root),
        ),
      ).rejects.toMatchObject({
        code: 'invalid_input',
        message: expect.stringContaining('different output paths'),
      });
      expect(checkout).not.toHaveBeenCalled();
    });
  });

  it.each([
    'src/zcl_sample.clas.abap',
    '.adt/tr/DEVK900001.json',
    '.adt/objects/CLAS/zcl_sample.clas.adt.json',
    '.adt/notes/0001234567.json',
  ])(
    'rejects --report targeting flow-managed path %s before checkout',
    async (report) => {
      const checkout = makeCheckout();
      const command = makeCommand(checkout);

      await withTempRoot(async (root) => {
        await expect(
          leaf(command).execute?.(
            { transport: 'DEVK900001', report },
            makeContext(root),
          ),
        ).rejects.toMatchObject({
          code: 'invalid_input',
          message: expect.stringContaining('--report'),
        });
        expect(checkout).not.toHaveBeenCalled();
      });
    },
  );

  it.skipIf(process.platform === 'win32')(
    'rejects --report paths whose in-root symlink parent points into src',
    async () => {
      const checkout = makeCheckout();
      const command = makeCommand(checkout);

      await withTempRoot(async (root) => {
        await mkdir(join(root, 'src'), { recursive: true });
        await symlink(join(root, 'src'), join(root, 'source-alias'));
        await expect(
          leaf(command).execute?.(
            { transport: 'DEVK900001', report: 'source-alias/report.json' },
            makeContext(root),
          ),
        ).rejects.toMatchObject({ code: 'invalid_input' });
        expect(checkout).not.toHaveBeenCalled();
      });
    },
  );

  it('removes stale report evidence before a checkout that later fails', async () => {
    const checkout = vi.fn<AdtFlowService['checkout']>(
      async (_input, hooks) => {
        await hooks?.beforeCheckout?.();
        throw new Error('checkout failed');
      },
    );
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      const report = join(root, '.adt/coverage.json');
      await mkdir(join(root, '.adt'), { recursive: true });
      await writeFile(report, '{"old":true}\n');
      await expect(
        leaf(command).execute?.(
          { transport: 'DEVK900001', report: '.adt/coverage.json' },
          makeContext(root),
        ),
      ).rejects.toThrow('checkout failed');
      await expect(readFile(report, 'utf8')).rejects.toMatchObject({
        code: 'ENOENT',
      });
    });
  });

  it('uses --report in report-path validation errors', async () => {
    const checkout = makeCheckout();
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      await expect(
        leaf(command).execute?.(
          { transport: 'DEVK900001', report: join(root, 'coverage.json') },
          makeContext(root),
        ),
      ).rejects.toMatchObject({
        code: 'invalid_input',
        message: expect.stringContaining('--report'),
      });
      expect(checkout).not.toHaveBeenCalled();
    });
  });

  it('rejects an absolute --partial-report path', async () => {
    const checkout = makeCheckout();
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      const ctx = makeContext(root);
      await expect(
        leaf(command).execute?.(
          {
            transport: 'DEVK900001',
            partial: true,
            partialReport: join(root, 'escape.json'),
          },
          ctx,
        ),
      ).rejects.toMatchObject({ code: 'invalid_input' });
      expect(checkout).not.toHaveBeenCalled();
    });
  });

  it('serializes skipped records in deterministic order', async () => {
    const report = 'import-gaps.json';
    const checkout = makeCheckout({
      requestedTransports: ['DEVK900001', 'DEVK900002'],
      scopeTransports: ['DEVK900001', 'DEVK900002'],
      skipped: [
        {
          object: 'CLAS/ZCL_B',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900002',
        },
        {
          object: 'CLAS/ZCL_A',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900001',
        },
        {
          object: 'CLAS/ZCL_A',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900002',
        },
      ],
    });
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      const ctx = makeContext(root);
      await leaf(command).execute?.(
        {
          transport: 'DEVK900001,DEVK900002',
          partial: true,
          partialReport: report,
        },
        ctx,
      );
      const parsed = JSON.parse(await readFile(join(root, report), 'utf8'));
      expect(parsed.skipped).toEqual([
        {
          object: 'CLAS/ZCL_A',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900001',
        },
        {
          object: 'CLAS/ZCL_A',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900002',
        },
        {
          object: 'CLAS/ZCL_B',
          component: 'main',
          diagnostic: 'SOURCE_HISTORY_INTERVENING_VERSION',
          sourceTransport: 'DEVK900002',
        },
      ]);
    });
  });

  it('does not write a partial report when checkout rejects', async () => {
    const report = 'import-gaps.json';
    const checkout = vi.fn(async () => {
      throw new Error('checkout failed');
    });
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      const ctx = makeContext(root);
      await expect(
        leaf(command).execute?.(
          { transport: 'DEVK900001', partial: true, partialReport: report },
          ctx,
        ),
      ).rejects.toThrow('checkout failed');
      await expect(readFile(join(root, report), 'utf8')).rejects.toThrow();
      const tmpFiles = await readdir(root);
      expect(tmpFiles.filter((f) => f.endsWith('.tmp'))).toEqual([]);
    });
  });

  it('rejects --partial-report without --partial opt-in', async () => {
    const checkout = makeCheckout();
    const command = makeCommand(checkout);

    await withTempRoot(async (root) => {
      const ctx = makeContext(root);
      await expect(
        leaf(command).execute?.(
          { transport: 'DEVK900001', partialReport: 'report.json' },
          ctx,
        ),
      ).rejects.toMatchObject({ code: 'invalid_input' });
      expect(checkout).not.toHaveBeenCalled();
    });
  });

  it.skipIf(process.platform === 'win32')(
    'rejects --partial-report escaping via a dangling symlink',
    async () => {
      const checkout = makeCheckout();
      const command = makeCommand(checkout);

      const root = await mkdtemp(join(tmpdir(), 'adt-flow-command-'));
      const external = await mkdtemp(join(tmpdir(), 'adt-flow-external-'));
      const linkPath = join(root, 'linked');
      await symlink(external, linkPath);
      await rm(external, { recursive: true, force: true });

      try {
        const ctx = makeContext(root);
        await expect(
          leaf(command).execute?.(
            {
              transport: 'DEVK900001',
              partial: true,
              partialReport: 'linked/new/report.json',
            },
            ctx,
          ),
        ).rejects.toMatchObject({ code: 'invalid_input' });
        expect(checkout).not.toHaveBeenCalled();
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === 'win32')(
    'rejects --partial-report when the target file is a symlink escaping the checkout',
    async () => {
      const checkout = makeCheckout();
      const command = makeCommand(checkout);

      const root = await mkdtemp(join(tmpdir(), 'adt-flow-command-'));
      const external = await mkdtemp(join(tmpdir(), 'adt-flow-external-'));
      const reportPath = join(root, 'report.json');
      // Pre-create the report file as a symlink pointing outside root.
      await symlink(join(external, 'evil.json'), reportPath);

      try {
        const ctx = makeContext(root);
        await expect(
          leaf(command).execute?.(
            {
              transport: 'DEVK900001',
              partial: true,
              partialReport: 'report.json',
            },
            ctx,
          ),
        ).rejects.toMatchObject({ code: 'invalid_input' });
        expect(checkout).not.toHaveBeenCalled();
      } finally {
        await rm(root, { recursive: true, force: true });
        await rm(external, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === 'win32')(
    'rejects --partial-report path containing a symlink loop',
    async () => {
      const checkout = makeCheckout();
      const command = makeCommand(checkout);

      const root = await mkdtemp(join(tmpdir(), 'adt-flow-command-'));
      // Create a symlink loop: root/loop/a -> root/loop/b, root/loop/b -> root/loop/a
      const loopDir = join(root, 'loop');
      await mkdir(loopDir);
      await symlink(join(loopDir, 'b'), join(loopDir, 'a'));
      await symlink(join(loopDir, 'a'), join(loopDir, 'b'));

      try {
        const ctx = makeContext(root);
        await expect(
          leaf(command).execute?.(
            {
              transport: 'DEVK900001',
              partial: true,
              partialReport: 'loop/a/report.json',
            },
            ctx,
          ),
        ).rejects.toMatchObject({ code: 'invalid_input' });
        expect(checkout).not.toHaveBeenCalled();
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it('forwards --note-impact-packages to checkout and index', async () => {
    const checkout = makeCheckout();
    const index = makeIndex();
    const createService = vi.fn(() => ({ checkout, index }));
    const command = createFlowCommand({
      getFormat: vi.fn(() => format),
      createService,
    });
    const ctx = makeContext('/workspace');

    await leaf(command).execute?.(
      { transport: 'DEVK900001', noteImpactPackages: 'Z,Y' },
      ctx,
    );
    expect(checkout).toHaveBeenCalledWith(
      expect.objectContaining({ noteImpactPackages: ['Z', 'Y'] }),
    );

    // The dashed spelling stays valid for direct plugin callers; tokens are
    // trimmed here and case-normalized by the service.
    await indexLeaf(command).execute?.(
      { transport: 'DEVK900001', 'note-impact-packages': ' /MYNS/ , z ' },
      ctx,
    );
    expect(index).toHaveBeenCalledWith(
      expect.objectContaining({ noteImpactPackages: ['/MYNS/', 'z'] }),
    );
  });

  it.each([',,', 'Z, ,Y'])(
    'rejects empty --note-impact-packages tokens (%s) before contacting SAP',
    async (noteImpactPackages) => {
      const checkout = makeCheckout();
      const getAdtClient = vi.fn(async () => ({}) as AdtClient);
      const command = createFlowCommand({
        getFormat: vi.fn(() => format),
        createService: vi.fn(() => ({ checkout, index: makeIndex() })),
      });
      const ctx = {
        cwd: '/workspace',
        config: { flow: { format: { id: 'abapgit' } } },
        logger: {
          debug: vi.fn(),
          info: vi.fn(),
          warn: vi.fn(),
          error: vi.fn(),
        },
        getAdtClient,
      } satisfies CliContext;

      await expect(
        leaf(command).execute?.(
          { transport: 'DEVK900001', noteImpactPackages },
          ctx,
        ),
      ).rejects.toMatchObject({
        code: 'invalid_input',
        message: expect.stringContaining('--note-impact-packages'),
      });
      expect(getAdtClient).not.toHaveBeenCalled();
      expect(checkout).not.toHaveBeenCalled();
    },
  );

  it.each([',,', 'Z, ,Y', 'Z*', 'Z PKG'])(
    'rejects invalid --note-impact-packages tokens (%s) on checkout and index',
    async (noteImpactPackages) => {
      const checkout = makeCheckout();
      const index = makeIndex();
      const getAdtClient = vi.fn(async () => ({}) as AdtClient);
      const command = createFlowCommand({
        getFormat: vi.fn(() => format),
        createService: vi.fn(() => ({ checkout, index })),
      });
      const ctx = {
        cwd: '/workspace',
        config: { flow: { format: { id: 'abapgit' } } },
        logger: {
          debug: vi.fn(),
          info: vi.fn(),
          warn: vi.fn(),
          error: vi.fn(),
        },
        getAdtClient,
      } satisfies CliContext;

      await expect(
        leaf(command).execute?.(
          { transport: 'DEVK900001', noteImpactPackages },
          ctx,
        ),
      ).rejects.toMatchObject({
        code: 'invalid_input',
        message: expect.stringContaining('--note-impact-packages'),
      });
      await expect(
        indexLeaf(command).execute?.(
          { transport: 'DEVK900001', noteImpactPackages },
          ctx,
        ),
      ).rejects.toMatchObject({
        code: 'invalid_input',
        message: expect.stringContaining('--note-impact-packages'),
      });
      expect(getAdtClient).not.toHaveBeenCalled();
      expect(checkout).not.toHaveBeenCalled();
      expect(index).not.toHaveBeenCalled();
    },
  );
});
