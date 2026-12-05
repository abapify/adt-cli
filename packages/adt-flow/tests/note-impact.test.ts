import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransportSourceManifest } from '@abapify/adk';
import { abapgitFormatPlugin } from '@abapify/adt-plugin-abapgit';
import type { UsageReferencesResult } from '@abapify/adt-client';
import { noteDescriptorPath } from '../src/identity';
import {
  noteDescriptorSchema,
  noteImpactSchema,
  type NoteDescriptor,
  type NoteImpact,
} from '../src/schemas';
import {
  normalizeNoteImpactPackages,
  createAdtFlowService,
} from '../src/service';
import type {
  FlowCheckoutDependencies,
  NoteImpactObjectRef,
} from '../src/types';

const NOTE = '0001234567';
const BARE_NOTE = '1234567';
const TRANSPORT_A = 'DEVK900001';
const TRANSPORT_B = 'DEVK900002';

const workspaces: string[] = [];

afterEach(async () => {
  await Promise.all(
    workspaces
      .splice(0)
      .map((workspace) => rm(workspace, { recursive: true, force: true })),
  );
});

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'adt-flow-note-impact-'));
  workspaces.push(root);
  return root;
}

function inventoryRow(values: {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  uri?: string;
  sourceTransport?: string;
}): NonNullable<TransportSourceManifest['inventory']>[number] {
  return {
    ...values,
    objFunc: '',
    sourceTransport: values.sourceTransport ?? TRANSPORT_A,
  };
}

function snoteManifest(options: {
  transports?: string[];
  inventory: ReturnType<typeof inventoryRow>[];
}): TransportSourceManifest {
  const transports = options.transports ?? [TRANSPORT_A];
  return {
    requestedTransports: transports,
    scopeTransports: transports,
    inventory: options.inventory,
    entries: [],
  };
}

const CLASS_URI = '/sap/bc/adt/oo/classes/cl_demo_std';
const FUNC_URI = '/sap/bc/adt/functions/groups/zdemo_fugr/fugr/z_demo_function';

function usageResult(
  references: UsageReferencesResult['references'],
  numberOfResults?: string,
): UsageReferencesResult {
  return {
    references,
    ...(numberOfResults ? { numberOfResults } : {}),
  };
}

function impactDependencies(
  manifest: TransportSourceManifest,
  impact: {
    resolve?: (object: NoteImpactObjectRef) => Promise<string | undefined>;
    find?: (options: {
      uri: string;
      maxResults?: number;
    }) => Promise<UsageReferencesResult>;
  } = {},
): FlowCheckoutDependencies {
  return {
    format: abapgitFormatPlugin,
    buildManifest: vi.fn(async () => manifest),
    readSource: vi.fn(async () => {
      throw new Error('note impact must not read source');
    }),
    loadObject: vi.fn(async () => {
      throw new Error('note impact must not load objects');
    }),
    resolveNoteObjectUri: impact.resolve ?? vi.fn(async () => undefined),
    findUsageReferences:
      impact.find ??
      vi.fn(async (): Promise<UsageReferencesResult> => ({ references: [] })),
  };
}

const config = {
  format: { id: 'abapgit', options: { folderLogic: 'prefix' } },
};

async function readNoteDescriptor(root: string): Promise<NoteDescriptor> {
  const text = await readFile(join(root, noteDescriptorPath(NOTE)), 'utf8');
  return JSON.parse(text) as NoteDescriptor;
}

describe('normalizeNoteImpactPackages', () => {
  it('trims, drops blanks, uppercases, deduplicates, and sorts', () => {
    expect(
      normalizeNoteImpactPackages([' z ', 'Y', '', '  ', 'z', '/myns/']),
    ).toEqual(['/MYNS/', 'Y', 'Z']);
    expect(normalizeNoteImpactPackages([])).toEqual([]);
  });
});

describe('optional where-used note impact', () => {
  it('enriches note descriptors with filtered callers and dedupes per resolved URI', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: '/DEMO/CL_STD->CHECK',
          wbtype: 'CLAS',
        }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: '/DEMO/CL_STD->VERIFY',
          wbtype: 'CLAS',
        }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'Z_DEMO_FUNCTION',
        }),
      ],
    });
    const resolve = vi.fn(async (object: NoteImpactObjectRef) => {
      if (object.type === 'METH') return CLASS_URI;
      if (object.type === 'FUNC') return FUNC_URI;
      return undefined;
    });
    const find = vi.fn(async (_options: { uri: string; maxResults?: number }) =>
      usageResult(
        [
          {
            name: 'ZDEMO_CALLER_A',
            type: 'CLAS',
            packageName: 'ZPKG_FIN',
            uri: '/sap/bc/adt/oo/classes/zdemo_caller_a',
            usageInformation: ' calls CHECK ',
          },
          {
            name: 'SAP_STANDARD',
            type: 'CLAS',
            packageName: 'SAP_BASIS',
          },
          {
            name: 'YDEMO_REPORT',
            type: 'PROG',
            packageName: 'YOTHER',
          },
          {
            name: 'ZDEMO_CALLER_A',
            type: 'CLAS',
            packageName: 'ZPKG_FIN',
            uri: '/sap/bc/adt/oo/classes/zdemo_caller_a',
            usageInformation: ' calls CHECK ',
          },
        ],
        '4',
      ),
    );
    const service = createAdtFlowService(
      impactDependencies(manifest, { resolve, find }),
    );

    const result = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: [' z ', 'Y'],
      config,
    });

    expect(result.sapCalls).toEqual({ manifest: 1, metadata: 0, source: 0 });
    // Two methods on the same class resolve to one class URI: exactly one
    // usageReferences call for that URI (plus one for the function module).
    expect(find).toHaveBeenCalledTimes(2);
    expect(
      find.mock.calls.filter(([{ uri }]) => uri === CLASS_URI),
    ).toHaveLength(1);
    // The usage request is deliberately uncapped so package filtering sees
    // every raw reference.
    expect(find).toHaveBeenCalledWith({ uri: CLASS_URI });
    expect(resolve).toHaveBeenCalledTimes(3);

    const descriptor = await readNoteDescriptor(root);
    expect(noteDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.impact).toEqual({
      packagePrefixes: ['Y', 'Z'],
      objects: [
        {
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'Z_DEMO_FUNCTION',
          status: 'analyzed',
          resolvedUri: FUNC_URI,
          callers: [
            {
              name: 'YDEMO_REPORT',
              type: 'PROG',
              packageName: 'YOTHER',
            },
            {
              name: 'ZDEMO_CALLER_A',
              type: 'CLAS',
              packageName: 'ZPKG_FIN',
              uri: '/sap/bc/adt/oo/classes/zdemo_caller_a',
              usageInformation: 'calls CHECK',
            },
          ],
          totalReferences: 4,
        },
        {
          pgmid: 'LIMU',
          type: 'METH',
          name: '/DEMO/CL_STD->CHECK',
          status: 'analyzed',
          resolvedUri: CLASS_URI,
          callers: [
            {
              name: 'YDEMO_REPORT',
              type: 'PROG',
              packageName: 'YOTHER',
            },
            {
              name: 'ZDEMO_CALLER_A',
              type: 'CLAS',
              packageName: 'ZPKG_FIN',
              uri: '/sap/bc/adt/oo/classes/zdemo_caller_a',
              usageInformation: 'calls CHECK',
            },
          ],
          totalReferences: 4,
        },
        {
          pgmid: 'LIMU',
          type: 'METH',
          name: '/DEMO/CL_STD->VERIFY',
          status: 'analyzed',
          resolvedUri: CLASS_URI,
          callers: [
            {
              name: 'YDEMO_REPORT',
              type: 'PROG',
              packageName: 'YOTHER',
            },
            {
              name: 'ZDEMO_CALLER_A',
              type: 'CLAS',
              packageName: 'ZPKG_FIN',
              uri: '/sap/bc/adt/oo/classes/zdemo_caller_a',
              usageInformation: 'calls CHECK',
            },
          ],
          totalReferences: 4,
        },
      ],
    } satisfies NoteImpact);
    expect(noteImpactSchema.safeParse(descriptor.impact).success).toBe(true);
    // Metadata-only: no src/ materialization, no object or source reads.
    await expect(readdir(join(root, 'src'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('falls back to references.length when numberOfResults is not a plain integer', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: NOTE }),
        inventoryRow({
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'CL_DEMO_STD',
        }),
      ],
    });
    const resolve = vi.fn(async () => CLASS_URI);
    const find = vi.fn(async () =>
      usageResult(
        [
          { name: 'ZDEMO_CALLER_A', packageName: 'ZPKG_FIN' },
          { name: 'ZDEMO_CALLER_B', packageName: 'ZPKG_FIN' },
        ],
        'many',
      ),
    );
    const service = createAdtFlowService(
      impactDependencies(manifest, { resolve, find }),
    );

    await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });

    const descriptor = await readNoteDescriptor(root);
    expect(descriptor.impact?.objects[0]).toMatchObject({
      status: 'analyzed',
      totalReferences: 2,
      callers: [
        { name: 'ZDEMO_CALLER_A', packageName: 'ZPKG_FIN' },
        { name: 'ZDEMO_CALLER_B', packageName: 'ZPKG_FIN' },
      ],
    });
  });

  it('forwards the inventory row uri to the resolver for zero extra search calls', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STD->CHECK',
          wbtype: 'CLAS',
          uri: '/sap/bc/adt/oo/classes/cl_demo_std/methods/check',
        }),
      ],
    });
    const resolve = vi.fn(async (object: NoteImpactObjectRef) => object.uri);
    const find = vi.fn(async () => usageResult([], '0'));
    const service = createAdtFlowService(
      impactDependencies(manifest, { resolve, find }),
    );

    await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });

    expect(resolve).toHaveBeenCalledWith({
      pgmid: 'LIMU',
      type: 'METH',
      name: 'CL_DEMO_STD->CHECK',
      wbtype: 'CLAS',
      uri: '/sap/bc/adt/oo/classes/cl_demo_std/methods/check',
    });
    // The usage request is deliberately uncapped so package filtering sees
    // every raw reference.
    expect(find).toHaveBeenCalledWith({
      uri: '/sap/bc/adt/oo/classes/cl_demo_std/methods/check',
    });
  });

  it('fails open per object without aborting the checkout', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_A->UNRESOLVED',
        }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_B->FAILING',
        }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'FUNC',
          name: 'Z_BROKEN_FUNCTION',
        }),
      ],
    });
    const resolve = vi.fn(async (object: NoteImpactObjectRef) => {
      if (object.name.includes('UNRESOLVED')) return undefined;
      if (object.type === 'METH') return CLASS_URI;
      throw new Error('resolver exploded');
    });
    const find = vi.fn(async ({ uri }: { uri: string }) => {
      if (uri === CLASS_URI) {
        throw new Error('usage references unavailable');
      }
      return usageResult([], '0');
    });
    const service = createAdtFlowService(
      impactDependencies(manifest, { resolve, find }),
    );

    const result = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });

    expect(result.descriptors).toContain('.adt/notes/0001234567.json');
    const descriptor = await readNoteDescriptor(root);
    expect(noteDescriptorSchema.safeParse(descriptor).success).toBe(true);
    expect(descriptor.impact?.objects).toEqual([
      {
        pgmid: 'LIMU',
        type: 'FUNC',
        name: 'Z_BROKEN_FUNCTION',
        status: 'error',
        callers: [],
        // Arbitrary injected error text is never persisted; only the
        // allowlisted generic phrase survives.
        error: 'Unrecognized SAP call failure',
      },
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_A->UNRESOLVED',
        status: 'unresolved',
        callers: [],
      },
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_B->FAILING',
        status: 'error',
        resolvedUri: CLASS_URI,
        callers: [],
        error: 'Unrecognized SAP call failure',
      },
    ]);
  });

  it('makes zero impact calls without the opt-in and preserves existing impact on re-runs', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STD->CHECK',
          wbtype: 'CLAS',
        }),
      ],
    });
    const resolveFirst = vi.fn(async () => CLASS_URI);
    const findFirst = vi.fn(async () =>
      usageResult([{ name: 'ZDEMO_CALLER_A', packageName: 'ZPKG_FIN' }], '1'),
    );
    const first = createAdtFlowService(
      impactDependencies(manifest, {
        resolve: resolveFirst,
        find: findFirst,
      }),
    );
    await first.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });
    const { descriptor: withImpact, text: impactText } = {
      descriptor: await readNoteDescriptor(root),
      text: await readFile(join(root, noteDescriptorPath(NOTE)), 'utf8'),
    };
    expect(withImpact.impact?.packagePrefixes).toEqual(['Z']);

    // Re-run without the flag: no impact ports may fire and the persisted
    // impact evidence must survive byte-for-byte.
    const resolveSecond = vi.fn(async () => undefined);
    const findSecond = vi.fn(async () => usageResult([]));
    const second = createAdtFlowService(
      impactDependencies(manifest, {
        resolve: resolveSecond,
        find: findSecond,
      }),
    );
    const replay = await second.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });
    expect(resolveSecond).not.toHaveBeenCalled();
    expect(findSecond).not.toHaveBeenCalled();
    const afterReplay = await readNoteDescriptor(root);
    expect(afterReplay.impact).toEqual(withImpact.impact);
    expect(await readFile(join(root, noteDescriptorPath(NOTE)), 'utf8')).toBe(
      impactText,
    );
    expect(
      replay.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);

    // A new run with different prefixes computes fresh impact instead of
    // reusing the stale evidence.
    const resolveThird = vi.fn(async () => CLASS_URI);
    const findThird = vi.fn(async () => usageResult([], '0'));
    const third = createAdtFlowService(
      impactDependencies(manifest, {
        resolve: resolveThird,
        find: findThird,
      }),
    );
    await third.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['/MYNS/'],
      config,
    });
    expect(findThird).toHaveBeenCalledTimes(1);
    const refreshed = await readNoteDescriptor(root);
    expect(refreshed.impact?.packagePrefixes).toEqual(['/MYNS/']);
  });

  it('computes impact from head-mode index runs as well', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'R3TR',
          type: 'CLAS',
          name: 'CL_DEMO_STD',
        }),
      ],
    });
    const resolve = vi.fn(async () => CLASS_URI);
    const find = vi.fn(async () =>
      usageResult([{ name: 'ZDEMO_CALLER_A', packageName: 'ZPKG_FIN' }], '1'),
    );
    const service = createAdtFlowService(
      impactDependencies(manifest, { resolve, find }),
    );

    const result = await service.index({
      root,
      transports: [TRANSPORT_A],
      noteImpactPackages: ['Z'],
      config,
    });

    expect(result.indexedOnly).toBe(true);
    expect(find).toHaveBeenCalledTimes(1);
    const descriptor = await readNoteDescriptor(root);
    expect(descriptor.impact?.objects).toEqual([
      {
        pgmid: 'R3TR',
        type: 'CLAS',
        name: 'CL_DEMO_STD',
        status: 'analyzed',
        resolvedUri: CLASS_URI,
        callers: [{ name: 'ZDEMO_CALLER_A', packageName: 'ZPKG_FIN' }],
        totalReferences: 1,
      },
    ]);
  });

  it('fails closed when impact is requested without dependency ports', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STD->CHECK',
        }),
      ],
    });
    const service = createAdtFlowService({
      format: abapgitFormatPlugin,
      buildManifest: vi.fn(async () => manifest),
      readSource: vi.fn(async () => {
        throw new Error('must not read source');
      }),
      loadObject: vi.fn(async () => {
        throw new Error('must not load objects');
      }),
    });

    await expect(
      service.checkout({
        root,
        transports: [TRANSPORT_A],
        mode: 'head',
        partial: true,
        verifyInventory: true,
        noteImpactPackages: ['Z'],
        config,
      }),
    ).rejects.toMatchObject({ code: 'invalid_input' });

    // Without the opt-in the same dependency set stays fully usable and
    // writes plain metadata-only descriptors.
    const result = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      config,
    });
    expect(result.descriptors).toContain('.adt/notes/0001234567.json');
    const descriptor = await readNoteDescriptor(root);
    expect(descriptor.impact).toBeUndefined();
  });

  it('merges impact across a second transport while keeping one usage call per URI', async () => {
    const root = await workspace();
    const firstManifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STD->CHECK',
        }),
      ],
    });
    const first = createAdtFlowService(
      impactDependencies(firstManifest, {
        resolve: async () => CLASS_URI,
        find: async () =>
          usageResult(
            [{ name: 'ZDEMO_CALLER_A', packageName: 'ZPKG_FIN' }],
            '1',
          ),
      }),
    );
    await first.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });

    const secondManifest = snoteManifest({
      transports: [TRANSPORT_B],
      inventory: [
        inventoryRow({
          pgmid: 'R3TR',
          type: 'NOTE',
          name: BARE_NOTE,
          sourceTransport: TRANSPORT_B,
        }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STD->CHECK',
          sourceTransport: TRANSPORT_B,
        }),
      ],
    });
    const findSecond = vi.fn(async () =>
      usageResult(
        [
          {
            name: 'ZDEMO_CALLER_A',
            packageName: 'ZPKG_FIN',
            uri: '/sap/bc/adt/oo/classes/zdemo_caller_a',
          },
        ],
        '1',
      ),
    );
    const second = createAdtFlowService(
      impactDependencies(secondManifest, {
        resolve: async () => CLASS_URI,
        find: findSecond,
      }),
    );
    const merged = await second.checkout({
      root,
      transports: [TRANSPORT_B],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });

    expect(
      merged.changed.filter((path) => path.startsWith('.adt/notes/')),
    ).toEqual([]);
    const descriptor = await readNoteDescriptor(root);
    expect(descriptor.transports).toEqual([TRANSPORT_A, TRANSPORT_B]);
    expect(findSecond).toHaveBeenCalledTimes(1);
    expect(descriptor.impact?.objects).toEqual([
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'CL_DEMO_STD->CHECK',
        status: 'analyzed',
        resolvedUri: CLASS_URI,
        callers: [
          {
            name: 'ZDEMO_CALLER_A',
            packageName: 'ZPKG_FIN',
            uri: '/sap/bc/adt/oo/classes/zdemo_caller_a',
          },
        ],
        totalReferences: 1,
      },
    ]);
  });

  it('bypasses the exact-head fast path when impact prefixes are requested', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STD->CHECK',
          wbtype: 'CLAS',
        }),
      ],
    });
    const resolve = vi.fn(async () => CLASS_URI);
    const find = vi.fn(async () =>
      usageResult([{ name: 'ZDEMO_CALLER_A', packageName: 'ZPKG_FIN' }], '1'),
    );
    const service = createAdtFlowService(
      impactDependencies(manifest, { resolve, find }),
    );

    const first = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });
    expect(first.descriptors).toContain(noteDescriptorPath(NOTE));

    // The transport descriptors now qualify for exact-head reuse, but the
    // requested impact prefixes must force the full path so the impact
    // evidence is recomputed instead of riding stale cached state.
    const second = await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      noteImpactPackages: ['Y'],
      config,
    });
    expect(second.fastPath).toBe('none');
    expect(find).toHaveBeenCalledTimes(2);
    const refreshed = await readNoteDescriptor(root);
    expect(refreshed.impact?.packagePrefixes).toEqual(['Y']);
  });

  it('filters the full usage result so callers beyond any server cap survive', async () => {
    const root = await workspace();
    const manifest = snoteManifest({
      inventory: [
        inventoryRow({ pgmid: 'R3TR', type: 'NOTE', name: BARE_NOTE }),
        inventoryRow({
          pgmid: 'LIMU',
          type: 'METH',
          name: 'CL_DEMO_STD->CHECK',
          wbtype: 'CLAS',
        }),
      ],
    });
    const references = [
      ...Array.from({ length: 500 }, (_, index) => ({
        name: `SAP_FILLER_${index}`,
        packageName: 'SAP_BASIS',
      })),
      { name: 'ZDEMO_LATE_CALLER', packageName: 'ZPKG_FIN' },
    ];
    const resolve = vi.fn(async () => CLASS_URI);
    const find = vi.fn(async () => usageResult(references, '501'));
    const service = createAdtFlowService(
      impactDependencies(manifest, { resolve, find }),
    );

    await service.checkout({
      root,
      transports: [TRANSPORT_A],
      mode: 'head',
      partial: true,
      verifyInventory: true,
      noteImpactPackages: ['Z'],
      config,
    });

    // The request must be uncapped: the package-matching caller sits beyond
    // the first 500 raw references and is still found.
    const descriptor = await readNoteDescriptor(root);
    expect(descriptor.impact?.objects[0]?.callers).toEqual([
      { name: 'ZDEMO_LATE_CALLER', packageName: 'ZPKG_FIN' },
    ]);
    expect(descriptor.impact?.objects[0]?.totalReferences).toBe(501);
  });
});
