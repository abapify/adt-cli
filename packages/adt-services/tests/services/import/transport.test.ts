/**
 * Unit tests for ImportService.importTransport()
 *
 * Covers:
 * - Comma-separated transport numbers (multi-TR positional arg)
 * - --save-tr-metadata writes .adt/tr/<TRKORR>.json (fixture, no SAP)
 *
 * The tests mock @abapify/adk and the format-loader to avoid real SAP calls.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AdkTransport } from '@abapify/adk';

// ──────────────────────────────────────────────────────────────────────
// Mock @abapify/adk
// ──────────────────────────────────────────────────────────────────────

const mockTaskObjects = [
  {
    pgmid: 'R3TR',
    type: 'CLAS',
    name: 'ZCL_ACTIVE',
    objFunc: '',
    uri: '/sap/bc/adt/oo/classes/zcl_active',
    description: 'Active class',
    key: 'R3TR/CLAS/ZCL_ACTIVE',
    isDeleted: false,
    raw: { pgmid: 'R3TR', type: 'CLAS', name: 'ZCL_ACTIVE', obj_func: '' },
  },
  {
    pgmid: 'R3TR',
    type: 'TABL',
    name: 'ZTABL_DEL',
    objFunc: 'D',
    uri: undefined,
    description: 'Table to delete',
    key: 'R3TR/TABL/ZTABL_DEL',
    isDeleted: true,
    raw: { pgmid: 'R3TR', type: 'TABL', name: 'ZTABL_DEL', obj_func: 'D' },
  },
];

function makeMockTransport(
  number: string,
  extraObjects: typeof mockTaskObjects = [],
) {
  const objects = [...mockTaskObjects, ...extraObjects];
  return {
    number,
    description: `Description for ${number}`,
    owner: 'DEV',
    status: 'D',
    statusText: 'Modifiable',
    target: 'PRD',
    tasks: [
      {
        number: `${number}T`,
        owner: 'DEV',
        description: 'Task 1',
        status: 'D',
        objects: objects,
      },
    ],
    objects,
  };
}

const mockTR1 = makeMockTransport('DEVK900001');
const mockTR2 = makeMockTransport('DEVK900002', [
  {
    pgmid: 'R3TR',
    type: 'PROG',
    name: 'ZPROG_ONLY_TR2',
    objFunc: '',
    uri: undefined,
    description: 'Prog only in TR2',
    key: 'R3TR/PROG/ZPROG_ONLY_TR2',
    isDeleted: false,
    raw: { pgmid: 'R3TR', type: 'PROG', name: 'ZPROG_ONLY_TR2', obj_func: '' },
  },
]);

vi.mock('@abapify/adk', () => {
  class AdkGenericObject {
    isLoaded = true;
  }

  const adkTransportGetFn = vi.fn(async (number: string) => {
    if (number === 'DEVK900001') return mockTR1;
    if (number === 'DEVK900002') return mockTR2;
    throw new Error(`Transport ${number} not found`);
  });

  class FakeMergedTransportView {
    transports: unknown[];
    _objects: (typeof mockTaskObjects)[number][];
    constructor(transports: { objects: (typeof mockTaskObjects)[number][] }[]) {
      this.transports = transports;
      const seen = new Set<string>();
      const all: (typeof mockTaskObjects)[number][] = [];
      for (const tr of transports) {
        for (const obj of tr.objects) {
          if (!seen.has(obj.key)) {
            seen.add(obj.key);
            all.push(obj);
          }
        }
      }
      this._objects = all;
    }
    get objects() {
      return this._objects;
    }
  }

  return {
    AdkGenericObject,
    initializeAdk: vi.fn(),
    getGlobalContext: vi.fn(() => ({ client: {} })),
    createAdkFactory: vi.fn(),
    AdkTransport: { get: adkTransportGetFn },
    AdkPackage: { get: vi.fn() },
    MergedTransportView: FakeMergedTransportView,
    resolveClassComponentOwnerName: vi.fn((reference: any) => {
      if (
        reference.pgmid?.toUpperCase() !== 'LIMU' ||
        reference.type?.toUpperCase() !== 'REPS'
      ) {
        return undefined;
      }
      const className = /\/oo\/classes\/([^/]+)/i.exec(
        reference.uri ?? '',
      )?.[1];
      return className
        ? decodeURIComponent(className).toUpperCase()
        : undefined;
    }),
    resolveProgramRepresentationType: vi.fn((reference: any) => {
      if (
        reference.pgmid?.trim().toUpperCase() !== 'LIMU' ||
        reference.type?.trim().toUpperCase() !== 'REPS'
      ) {
        return undefined;
      }
      const wbtype = reference.wbtype?.trim().toUpperCase();
      const uri = reference.uri?.trim() ?? '';
      if (
        wbtype?.startsWith('FUGR/') ||
        wbtype?.startsWith('CLAS/') ||
        /^\/sap\/bc\/adt\/functions\/groups\/[^/]+\/(?:includes|fmodules)\/[^/]+(?:[/?#]|$)/i.test(
          uri,
        ) ||
        /\/oo\/classes\/[^/]+/i.test(uri)
      ) {
        return undefined;
      }
      if (wbtype === undefined || wbtype === 'PROG' || wbtype === 'PROG/P') {
        return 'PROG';
      }
      if (wbtype === 'PROG/I' || wbtype === 'INCL') return 'PROG/I';
      return undefined;
    }),
    matchesSelector: (
      obj: { objFunc: string; pgmid: string },
      sel: { objFunc?: string; pgmid?: string },
    ) => {
      if (sel.objFunc !== undefined && obj.objFunc !== sel.objFunc)
        return false;
      if (sel.pgmid !== undefined && obj.pgmid !== sel.pgmid) return false;
      return true;
    },
  };
});

// ──────────────────────────────────────────────────────────────────────
// Mock format-loader
// ──────────────────────────────────────────────────────────────────────

const mockPlugin = {
  name: 'mock-plugin',
  description: 'Mock plugin for testing',
  instance: {
    name: 'mock-plugin',
    description: 'Mock plugin for testing',
    registry: {
      isSupported: vi.fn(() => false), // skip all objects (treat as unsupported → skipped)
    },
    format: {
      import: vi.fn(
        async (): Promise<{ success: boolean; filesCreated: string[] }> => ({
          success: true,
          filesCreated: [],
        }),
      ),
      delete: vi.fn(async () => ({ success: true, filesRemoved: [] })),
    },
    hooks: {},
  },
};

vi.mock('../../../src/utils/format-loader', () => ({
  loadFormatPlugin: vi.fn(async () => mockPlugin),
  parseFormatSpec: vi.fn((spec: string) => ({
    package: spec,
    preset: undefined,
  })),
}));

// ──────────────────────────────────────────────────────────────────────
// Mock config
// ──────────────────────────────────────────────────────────────────────

vi.mock('../../../src/utils/destinations', () => ({
  getConfig: vi.fn(async () => ({ raw: {} })),
}));

async function runImport(
  opts: import('../../../src/services/import/service').TransportImportOptions,
) {
  const { ImportService } =
    await import('../../../src/services/import/service');
  return new ImportService().importTransport(opts);
}

// ──────────────────────────────────────────────────────────────────────
// Tests
// ──────────────────────────────────────────────────────────────────────

describe('ImportService.importTransport()', () => {
  let tmpDir: string;

  beforeEach(async () => {
    mockPlugin.instance.registry.isSupported.mockReset().mockReturnValue(false);
    mockPlugin.instance.format.import
      .mockReset()
      .mockResolvedValue({ success: true });
    mockPlugin.instance.format.delete
      .mockReset()
      .mockResolvedValue({ success: true, filesRemoved: [] });
    tmpDir = await mkdtemp(join(tmpdir(), 'import-transport-test-'));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  function makeLoadableTransport(number: string, name: string) {
    const object = {
      pgmid: 'R3TR',
      type: 'TOBJ',
      name,
      objFunc: '',
      uri: undefined,
      description: 'Loadable fixture',
      key: `R3TR/TOBJ/${name}`,
      isDeleted: false,
      raw: { pgmid: 'R3TR', type: 'TOBJ', name, obj_func: '' },
      load: vi.fn(async () => ({ name })),
    };
    return {
      number,
      description: `Description for ${number}`,
      owner: 'DEV',
      status: 'D',
      statusText: 'Modifiable',
      target: 'PRD',
      tasks: [
        {
          number: `${number}T`,
          owner: 'DEV',
          description: 'Task 1',
          status: 'D',
          objects: [object],
        },
      ],
      objects: [object],
    };
  }

  it('accepts a single transport number', async () => {
    const result = await runImport({
      transportNumber: 'DEVK900001',
      outputPath: tmpDir,
      format: 'mock',
    });
    expect(result.transportNumber).toBe('DEVK900001');
    expect(result.totalObjects).toBe(mockTR1.objects.length);
  });

  it('accepts comma-separated transport numbers (multi-TR)', async () => {
    const result = await runImport({
      transportNumber: 'DEVK900001,DEVK900002',
      outputPath: tmpDir,
      format: 'mock',
    });

    // Returns the first TR as primary
    expect(result.transportNumber).toBe('DEVK900001');

    // totalObjects = union of TR1 objects + extra object from TR2 (deduplicated by key)
    const tr2Extra = mockTR2.objects.filter(
      (o) => !mockTR1.objects.some((tr1o) => tr1o.key === o.key),
    );
    expect(result.totalObjects).toBe(mockTR1.objects.length + tr2Extra.length);
  });

  it('deduplicates transport numbers when repeated', async () => {
    // 'DEVK900001,DEVK900001' should be deduped to a single load
    const result = await runImport({
      transportNumber: 'DEVK900001, DEVK900001 ', // duplicate with whitespace
      outputPath: tmpDir,
      format: 'mock',
    });

    // Result should be same as single-TR import (no double-counting)
    expect(result.transportNumber).toBe('DEVK900001');
    expect(result.totalObjects).toBe(mockTR1.objects.length);
  });

  it('imports a program and differently named include separately despite shared contextRef', async () => {
    const includeLoad = vi.fn(async () => ({
      type: 'PROG/I',
      name: 'ZMAIN_INCLUDE',
      data: async () => ({
        contextRef: { type: 'PROG', name: 'ZMAIN_PROGRAM' },
      }),
    }));
    const programLoad = vi.fn(async () => ({
      type: 'PROG',
      name: 'ZMAIN_PROGRAM',
    }));
    const include = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZMAIN_INCLUDE',
      wbtype: 'PROG/I',
      objFunc: '',
      key: 'LIMU/REPS/ZMAIN_INCLUDE',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZMAIN_INCLUDE',
        wbtype: 'PROG/I',
      },
      load: includeLoad,
    };
    const program = {
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZMAIN_PROGRAM',
      objFunc: '',
      key: 'R3TR/PROG/ZMAIN_PROGRAM',
      isDeleted: false,
      raw: { pgmid: 'R3TR', type: 'PROG', name: 'ZMAIN_PROGRAM' },
      load: programLoad,
    };
    const mockTransport = makeMockTransport('DEVK900010', [
      program,
      include,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      await runImport({
        transportNumber: 'DEVK900010',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
      });

      expect(includeLoad).toHaveBeenCalledOnce();
      expect(programLoad).toHaveBeenCalledOnce();
      expect(mockPlugin.instance.format.import).toHaveBeenCalledTimes(2);
      expect(
        mockPlugin.instance.format.import.mock.calls.map(
          ([object]) => object.name,
        ),
      ).toEqual(['ZMAIN_PROGRAM', 'ZMAIN_INCLUDE']);
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('imports sibling includes separately when they share a contextRef', async () => {
    const makeInclude = (name: string) => {
      const load = vi.fn(async () => ({
        type: 'PROG/I',
        name,
        data: async () => ({
          contextRef: { type: 'PROG', name: 'ZMAIN_PROGRAM' },
        }),
      }));
      return {
        object: {
          pgmid: 'LIMU',
          type: 'REPS',
          name,
          wbtype: 'PROG/I',
          objFunc: '',
          key: `LIMU/REPS/${name}`,
          isDeleted: false,
          raw: { pgmid: 'LIMU', type: 'REPS', name, wbtype: 'PROG/I' },
          load,
        },
        load,
      };
    };
    const top = makeInclude('ZMAIN_TOP');
    const functionInclude = makeInclude('ZMAIN_F01');
    const mockTransport = makeMockTransport('DEVK900014', [
      top.object,
      functionInclude.object,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      await runImport({
        transportNumber: 'DEVK900014',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
      });

      expect(top.load).toHaveBeenCalledOnce();
      expect(functionInclude.load).toHaveBeenCalledOnce();
      expect(mockPlugin.instance.format.import).toHaveBeenCalledTimes(2);
      expect(
        mockPlugin.instance.format.import.mock.calls.map(
          ([object]) => object.name,
        ),
      ).toEqual(['ZMAIN_TOP', 'ZMAIN_F01']);
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('deduplicates same-named PROG and PROG/I refs by representation name despite contextRef', async () => {
    const includeLoad = vi.fn(async () => ({
      type: 'PROG/I',
      name: 'ZDEMO_INCL',
      data: async () => ({
        contextRef: { type: 'PROG', name: 'ZMAIN_PROGRAM' },
      }),
    }));
    const programLoad = vi.fn(async () => ({
      type: 'PROG',
      name: 'ZDEMO_INCL',
    }));
    const include = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZDEMO_INCL',
      wbtype: 'PROG/I',
      objFunc: '',
      key: 'LIMU/REPS/ZDEMO_INCL',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZDEMO_INCL',
        wbtype: 'PROG/I',
      },
      load: includeLoad,
    };
    const program = {
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_INCL',
      objFunc: '',
      key: 'R3TR/PROG/ZDEMO_INCL',
      isDeleted: false,
      raw: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_INCL' },
      load: programLoad,
    };
    const mockTransport = makeMockTransport('DEVK900015', [
      program,
      include,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      await runImport({
        transportNumber: 'DEVK900015',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
      });

      expect(includeLoad).toHaveBeenCalledOnce();
      expect(programLoad).not.toHaveBeenCalled();
      expect(mockPlugin.instance.format.import).toHaveBeenCalledOnce();
      expect(
        mockPlugin.instance.format.import.mock.calls[0]?.[0],
      ).toMatchObject({ type: 'PROG/I', name: 'ZDEMO_INCL' });
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('includes PROG/I entries when the caller selects only PROG/I', async () => {
    const include = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZSELECTED_INCLUDE',
      wbtype: 'PROG/I',
      objFunc: '',
      key: 'LIMU/REPS/ZSELECTED_INCLUDE',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZSELECTED_INCLUDE',
        wbtype: 'PROG/I',
      },
      load: vi.fn(async () => ({ type: 'PROG/I' })),
    };
    const mockTransport = makeMockTransport('DEVK900015', [
      include,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      await runImport({
        transportNumber: 'DEVK900015',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG/I'],
        applyDeletions: false,
      });

      expect(mockPlugin.instance.registry.isSupported).toHaveBeenCalledWith(
        'PROG',
      );
      expect(mockPlugin.instance.format.import).toHaveBeenCalledOnce();
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('does not load PROG/I entries when the format does not support PROG', async () => {
    const load = vi.fn(async () => ({ type: 'PROG/I' }));
    const include = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZUNSUPPORTED_INCLUDE',
      wbtype: 'PROG/I',
      objFunc: '',
      key: 'LIMU/REPS/ZUNSUPPORTED_INCLUDE',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZUNSUPPORTED_INCLUDE',
        wbtype: 'PROG/I',
      },
      load,
    };
    const mockTransport = makeMockTransport('DEVK900019', [
      include,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(false);

    try {
      await runImport({
        transportNumber: 'DEVK900019',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
      });

      expect(mockPlugin.instance.registry.isSupported).toHaveBeenCalledWith(
        'PROG',
      );
      expect(load).not.toHaveBeenCalled();
      expect(mockPlugin.instance.format.import).not.toHaveBeenCalled();
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('limits concurrent PROG/I loads to the import concurrency', async () => {
    let active = 0;
    let maxActive = 0;
    const includes = Array.from({ length: 7 }, (_, index) => {
      const name = `ZCONCURRENT_INCLUDE_${index}`;
      return {
        pgmid: 'LIMU',
        type: 'REPS',
        name,
        wbtype: 'PROG/I',
        objFunc: '',
        key: `LIMU/REPS/${name}`,
        isDeleted: false,
        raw: { pgmid: 'LIMU', type: 'REPS', name, wbtype: 'PROG/I' },
        load: vi.fn(async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;
          return { type: 'PROG/I' };
        }),
      };
    });
    const mockTransport = makeMockTransport('DEVK900020', [
      ...includes,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      await runImport({
        transportNumber: 'DEVK900020',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
      });

      expect(maxActive).toBe(5);
      expect(
        includes.every((include) => include.load.mock.calls.length === 1),
      ).toBe(true);
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('prefers PROG/I when LIMU REPS precedes its R3TR PROG owner', async () => {
    const includeLoad = vi.fn(async () => ({ type: 'PROG/I' }));
    const programLoad = vi.fn(async () => ({ type: 'PROG' }));
    const include = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZDEMO_REVERSE_01',
      wbtype: 'PROG/I',
      objFunc: '',
      key: 'LIMU/REPS/ZDEMO_REVERSE_01',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZDEMO_REVERSE_01',
        wbtype: 'PROG/I',
      },
      load: includeLoad,
    };
    const program = {
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_REVERSE_01',
      objFunc: '',
      key: 'R3TR/PROG/ZDEMO_REVERSE_01',
      isDeleted: false,
      raw: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_REVERSE_01' },
      load: programLoad,
    };
    const mockTransport = makeMockTransport('DEVK900011', [
      include,
      program,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      await runImport({
        transportNumber: 'DEVK900011',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
      });

      expect(includeLoad).toHaveBeenCalledOnce();
      expect(programLoad).not.toHaveBeenCalled();
      expect(mockPlugin.instance.format.import).toHaveBeenCalledOnce();
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('uses the existing PROG owner when its include returns 404', async () => {
    const includeLoad = vi.fn(async () => {
      throw Object.assign(new Error('include not found'), { status: 404 });
    });
    const programLoad = vi.fn(async () => ({ type: 'PROG' }));
    const include = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZDEMO_MISSING_INCLUDE',
      wbtype: 'PROG/I',
      objFunc: '',
      key: 'LIMU/REPS/ZDEMO_MISSING_INCLUDE',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZDEMO_MISSING_INCLUDE',
        wbtype: 'PROG/I',
      },
      load: includeLoad,
    };
    const program = {
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZDEMO_MISSING_INCLUDE',
      objFunc: '',
      key: 'R3TR/PROG/ZDEMO_MISSING_INCLUDE',
      isDeleted: false,
      raw: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_MISSING_INCLUDE' },
      load: programLoad,
    };
    const mockTransport = makeMockTransport('DEVK900016', [
      include,
      program,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      const result = await runImport({
        transportNumber: 'DEVK900016',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
        removeMissingObjects: true,
      });

      expect(includeLoad).toHaveBeenCalledOnce();
      expect(programLoad).toHaveBeenCalledOnce();
      expect(mockPlugin.instance.format.delete).not.toHaveBeenCalled();
      expect(mockPlugin.instance.format.import).toHaveBeenCalledOnce();
      expect(result.results.deleted).toBe(0);
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it.each([
    {
      outcome: 'deleted',
      deleteResult: {
        success: true,
        filesRemoved: ['/tmp/zdemo_missing_01.prog.abap'],
      },
      expectedDeleted: 2,
      expectedFailed: 0,
    },
    {
      outcome: 'failed',
      deleteResult: {
        success: false,
        filesRemoved: [],
        errors: ['delete failed'],
      },
      expectedDeleted: 0,
      expectedFailed: 2,
    },
  ])(
    'deletes a missing deduplicated program batch by its owner and counts both entries as $outcome',
    async ({ deleteResult, expectedDeleted, expectedFailed }) => {
      const programLoad = vi.fn(async () => null);
      const includeLoad = vi.fn(async () => null);
      const program = {
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZDEMO_MISSING_01',
        objFunc: '',
        key: 'R3TR/PROG/ZDEMO_MISSING_01',
        isDeleted: false,
        raw: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_MISSING_01' },
        load: programLoad,
      };
      const include = {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZDEMO_MISSING_01',
        wbtype: 'PROG/I',
        objFunc: '',
        key: 'LIMU/REPS/ZDEMO_MISSING_01',
        isDeleted: false,
        raw: {
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZDEMO_MISSING_01',
          wbtype: 'PROG/I',
        },
        load: includeLoad,
      };
      const mockTransport = makeMockTransport('DEVK900012', [
        program,
        include,
      ] as typeof mockTaskObjects);
      vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
      mockPlugin.instance.registry.isSupported.mockReturnValue(true);
      mockPlugin.instance.format.delete.mockResolvedValueOnce(deleteResult);

      try {
        const result = await runImport({
          transportNumber: 'DEVK900012',
          outputPath: tmpDir,
          format: 'mock',
          objectTypes: ['PROG'],
          applyDeletions: false,
          removeMissingObjects: true,
        });

        expect(includeLoad).toHaveBeenCalledOnce();
        expect(programLoad).toHaveBeenCalledOnce();
        expect(mockPlugin.instance.format.delete).toHaveBeenCalledWith(
          { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_MISSING_01' },
          tmpDir,
          expect.any(Object),
        );
        expect(result.results.deleted).toBe(expectedDeleted);
        expect(result.results.failed).toBe(expectedFailed);
      } finally {
        mockPlugin.instance.registry.isSupported.mockReturnValue(false);
      }
    },
  );

  it.each([
    {
      wbtype: 'FUGR/I',
      uri: undefined,
      label: 'function-group subtype',
    },
    {
      wbtype: undefined,
      uri: '/sap/bc/adt/functions/groups/zfg/includes/zfgf01',
      label: 'function-group URI',
    },
    { wbtype: 'TABL/DS', uri: undefined, label: 'unknown subtype' },
  ])(
    'does not classify LIMU REPS with $label as a PROG import',
    async ({ wbtype, uri }) => {
      const object = {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZDEMO_FUGR_INC_01',
        wbtype,
        uri,
        objFunc: '',
        key: 'LIMU/REPS/ZDEMO_FUGR_INC_01',
        isDeleted: false,
        raw: {
          pgmid: 'LIMU',
          type: 'REPS',
          name: 'ZDEMO_FUGR_INC_01',
          wbtype,
          uri,
        },
        load: vi.fn(async () => ({ type: 'REPS' })),
      };
      const mockTransport = makeMockTransport('DEVK900013', [
        object,
      ] as typeof mockTaskObjects);
      vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);

      const result = await runImport({
        transportNumber: 'DEVK900013',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['PROG'],
        applyDeletions: false,
      });

      expect(result.results.success).toBe(0);
      expect(result.results.skipped).toBe(0);
      expect(mockPlugin.instance.registry.isSupported).not.toHaveBeenCalled();
      expect(mockPlugin.instance.format.import).not.toHaveBeenCalled();
    },
  );

  it('keeps class-owned LIMU REPS out of PROG imports', async () => {
    const object = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZCL_OWNER======CCDEF',
      wbtype: 'CLAS/INC',
      uri: '/sap/bc/adt/oo/classes/zcl_owner/includes/zcl_owner======ccdef',
      objFunc: '',
      key: 'LIMU/REPS/ZCL_OWNER======CCDEF',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZCL_OWNER======CCDEF',
        wbtype: 'CLAS/INC',
        uri: '/sap/bc/adt/oo/classes/zcl_owner/includes/zcl_owner======ccdef',
      },
      load: vi.fn(async () => ({ type: 'CLAS' })),
    };
    const mockTransport = makeMockTransport('DEVK900017', [
      object,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);
    mockPlugin.instance.registry.isSupported.mockReturnValue(true);

    try {
      await runImport({
        transportNumber: 'DEVK900017',
        outputPath: tmpDir,
        format: 'mock',
        objectTypes: ['CLAS'],
        applyDeletions: false,
      });

      expect(mockPlugin.instance.registry.isSupported).toHaveBeenCalledWith(
        'CLAS',
      );
      expect(mockPlugin.instance.registry.isSupported).not.toHaveBeenCalledWith(
        'PROG',
      );
      expect(mockPlugin.instance.format.import).toHaveBeenCalledOnce();
    } finally {
      mockPlugin.instance.registry.isSupported.mockReturnValue(false);
    }
  });

  it('does not load class-owned LIMU REPS when only PROG is selected', async () => {
    const load = vi.fn(async () => ({ type: 'CLAS' }));
    const object = {
      pgmid: 'LIMU',
      type: 'REPS',
      name: 'ZCL_OWNER======CCDEF',
      wbtype: 'CLAS/INC',
      uri: '/sap/bc/adt/oo/classes/zcl_owner/includes/zcl_owner======ccdef',
      objFunc: '',
      key: 'LIMU/REPS/ZCL_OWNER======CCDEF',
      isDeleted: false,
      raw: {
        pgmid: 'LIMU',
        type: 'REPS',
        name: 'ZCL_OWNER======CCDEF',
        wbtype: 'CLAS/INC',
        uri: '/sap/bc/adt/oo/classes/zcl_owner/includes/zcl_owner======ccdef',
      },
      load,
    };
    const mockTransport = makeMockTransport('DEVK900018', [
      object,
    ] as typeof mockTaskObjects);
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTransport as any);

    await runImport({
      transportNumber: 'DEVK900018',
      outputPath: tmpDir,
      format: 'mock',
      objectTypes: ['PROG'],
      applyDeletions: false,
    });

    expect(load).not.toHaveBeenCalled();
    expect(mockPlugin.instance.registry.isSupported).not.toHaveBeenCalled();
    expect(mockPlugin.instance.format.import).not.toHaveBeenCalled();
  });

  it('writes .adt/tr/<TRKORR>.json when saveTrMetadata is true', async () => {
    const result = await runImport({
      transportNumber: 'DEVK900001',
      outputPath: tmpDir,
      format: 'mock',
      saveTrMetadata: true,
    });

    expect(result.metadataFiles).toBeDefined();
    expect(result.metadataFiles).toHaveLength(1);

    const metaPath = join(tmpDir, '.adt', 'tr', 'DEVK900001.json');
    const raw = await readFile(metaPath, 'utf-8');
    const meta = JSON.parse(raw) as {
      number: string;
      owner: string;
      desc: string;
      status: string;
      tasks: Array<{
        number: string;
        objects: Array<{ pgmid: string; type: string; obj_func: string }>;
      }>;
      fetchedAt: string;
      import: { format: string; success: number };
    };

    expect(meta.number).toBe('DEVK900001');
    expect(meta.owner).toBe('DEV');
    expect(meta.desc).toBe('Description for DEVK900001');
    expect(meta.status).toBe('D');
    expect(Array.isArray(meta.tasks)).toBe(true);
    expect(meta.tasks[0].objects.length).toBeGreaterThan(0);
    // obj_func field is present
    expect('obj_func' in meta.tasks[0].objects[0]).toBe(true);
    // fetchedAt is an ISO date string
    expect(new Date(meta.fetchedAt).toISOString()).toBe(meta.fetchedAt);
    // import block is present
    expect(meta.import.format).toBe('mock');
  });

  it('writes one metadata file per TR when multiple transports are used', async () => {
    const result = await runImport({
      transportNumber: 'DEVK900001,DEVK900002',
      outputPath: tmpDir,
      format: 'mock',
      saveTrMetadata: true,
    });

    expect(result.metadataFiles).toBeDefined();
    expect(result.metadataFiles).toHaveLength(2);

    const meta1Path = join(tmpDir, '.adt', 'tr', 'DEVK900001.json');
    const meta2Path = join(tmpDir, '.adt', 'tr', 'DEVK900002.json');

    const meta1 = JSON.parse(await readFile(meta1Path, 'utf-8')) as {
      number: string;
    };
    const meta2 = JSON.parse(await readFile(meta2Path, 'utf-8')) as {
      number: string;
    };

    expect(meta1.number).toBe('DEVK900001');
    expect(meta2.number).toBe('DEVK900002');
  });

  it('does NOT write metadata files when saveTrMetadata is false (default)', async () => {
    const result = await runImport({
      transportNumber: 'DEVK900001',
      outputPath: tmpDir,
      format: 'mock',
      // saveTrMetadata not set (defaults to false)
    });

    expect(result.metadataFiles).toBeUndefined();
  });

  it('should delete objects that cannot be fetched when removeMissingObjects is true', async () => {
    // Object is in TR but load() returns null → simulate "not found in SAP"
    const missingObj = {
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZPROG_MISSING',
      objFunc: '',
      uri: undefined,
      description: 'Missing program',
      key: 'R3TR/PROG/ZPROG_MISSING',
      isDeleted: false,
      raw: { pgmid: 'R3TR', type: 'PROG', name: 'ZPROG_MISSING', obj_func: '' },
      load: vi.fn(async () => null),
    };

    const mockTRmissing = {
      number: 'DEVK900003',
      description: 'Transport with missing object',
      owner: 'DEV',
      status: 'D',
      statusText: 'Modifiable',
      target: 'PRD',
      tasks: [
        {
          number: 'DEVK900003T',
          owner: 'DEV',
          description: 'Task',
          status: 'D',
          objects: [missingObj],
        },
      ],
      objects: [missingObj],
    };

    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTRmissing as any);
    // PROG is "supported" for this test so the service proceeds past the isSupported check
    mockPlugin.instance.registry.isSupported.mockReturnValueOnce(true);
    // Delete reports one removed file
    mockPlugin.instance.format.delete.mockResolvedValueOnce({
      success: true,
      filesRemoved: [`${tmpDir}/src/zprog_missing.prog.abap`],
    });

    const result = await runImport({
      transportNumber: 'DEVK900003',
      outputPath: tmpDir,
      format: 'mock',
      removeMissingObjects: true,
    });

    expect(result.results.deleted).toBe(1);
    expect(result.filesRemoved).toEqual([
      `${tmpDir}/src/zprog_missing.prog.abap`,
    ]);
    expect(mockPlugin.instance.format.delete).toHaveBeenCalledWith(
      { pgmid: 'R3TR', type: 'PROG', name: 'ZPROG_MISSING' },
      tmpDir,
      expect.any(Object),
    );
  });

  it('counts missing objects as skipped (not deleted) when removeMissingObjects is false (default)', async () => {
    const missingObj = {
      pgmid: 'R3TR',
      type: 'PROG',
      name: 'ZPROG_MISSING2',
      objFunc: '',
      uri: undefined,
      description: 'Missing program 2',
      key: 'R3TR/PROG/ZPROG_MISSING2',
      isDeleted: false,
      raw: {
        pgmid: 'R3TR',
        type: 'PROG',
        name: 'ZPROG_MISSING2',
        obj_func: '',
      },
      load: vi.fn(async () => null),
    };

    const mockTRmissing2 = {
      number: 'DEVK900004',
      description: 'Transport with missing object 2',
      owner: 'DEV',
      status: 'D',
      statusText: 'Modifiable',
      target: 'PRD',
      tasks: [
        {
          number: 'DEVK900004T',
          owner: 'DEV',
          description: 'Task',
          status: 'D',
          objects: [missingObj],
        },
      ],
      objects: [missingObj],
    };

    vi.mocked(AdkTransport.get).mockResolvedValueOnce(mockTRmissing2 as any);
    mockPlugin.instance.registry.isSupported.mockReturnValueOnce(true);

    const result = await runImport({
      transportNumber: 'DEVK900004',
      outputPath: tmpDir,
      format: 'mock',
      // removeMissingObjects not set → default false
    });

    // Missing object → skipped, not deleted
    expect(result.results.deleted).toBe(0);
    expect(result.results.skipped).toBeGreaterThan(0);
    expect(result.filesRemoved).toBeUndefined();
  });

  it('materializes hashes centrally from successful filesCreated for any plugin', async () => {
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(
      makeLoadableTransport('DEVK900010', 'ZMOCK') as any,
    );
    mockPlugin.instance.registry.isSupported.mockReturnValueOnce(true);
    mockPlugin.instance.format.import.mockImplementationOnce(async () => {
      await mkdir(join(tmpDir, 'src', 'nested'), { recursive: true });
      await writeFile(
        join(tmpDir, 'src', 'nested', 'a.bin'),
        Buffer.from([0, 255, 1, 2]),
      );
      await writeFile(join(tmpDir, 'src', 'nested', 'z.bin'), 'payload');
      return {
        success: true,
        filesCreated: [
          join(tmpDir, 'src', 'nested', 'z.bin'),
          join(tmpDir, 'src', 'nested', 'a.bin'),
          join(tmpDir, 'src', 'nested', 'a.bin'),
        ],
      };
    });

    const result = await runImport({
      transportNumber: 'DEVK900010',
      outputPath: tmpDir,
      format: 'mock',
      saveTrMetadata: true,
    });

    expect(result.results).toMatchObject({ success: 1, failed: 0 });
    const metadata = JSON.parse(
      await readFile(join(tmpDir, '.adt/tr/DEVK900010.json'), 'utf8'),
    );
    const expectedFiles = await Promise.all(
      ['src/nested/a.bin', 'src/nested/z.bin'].map(async (path) => ({
        path,
        sha256: createHash('sha256')
          .update(await readFile(join(tmpDir, path)))
          .digest('hex'),
      })),
    );
    expect(metadata.import.materialization).toEqual({
      schemaVersion: 1,
      objects: [
        {
          objectKeys: ['R3TR/TOBJ/ZMOCK'],
          files: expectedFiles,
        },
      ],
    });
  });

  it('fails the batch when a reported materialized file cannot be read', async () => {
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(
      makeLoadableTransport('DEVK900011', 'ZMISSING_FILE') as any,
    );
    mockPlugin.instance.registry.isSupported.mockReturnValueOnce(true);
    mockPlugin.instance.format.import.mockImplementationOnce(async () => ({
      success: true,
      filesCreated: [join(tmpDir, 'src', 'missing.tobj.xml')],
    }));

    const result = await runImport({
      transportNumber: 'DEVK900011',
      outputPath: tmpDir,
      format: 'mock',
      saveTrMetadata: true,
    });

    expect(result.results).toMatchObject({ success: 0, failed: 1 });
    const metadata = JSON.parse(
      await readFile(join(tmpDir, '.adt/tr/DEVK900011.json'), 'utf8'),
    );
    expect(metadata.import.materialization).toEqual({
      schemaVersion: 1,
      objects: [],
    });
  });

  it('fails before hashing a reported file outside the output tree', async () => {
    const outputRoot = join(tmpDir, 'repo');
    await mkdir(outputRoot, { recursive: true });
    await writeFile(join(tmpDir, 'outside.tobj.xml'), 'outside bytes');
    vi.mocked(AdkTransport.get).mockResolvedValueOnce(
      makeLoadableTransport('DEVK900012', 'ZOUTSIDE') as any,
    );
    mockPlugin.instance.registry.isSupported.mockReturnValueOnce(true);
    mockPlugin.instance.format.import.mockImplementationOnce(async () => ({
      success: true,
      filesCreated: [join(tmpDir, 'outside.tobj.xml')],
    }));

    const result = await runImport({
      transportNumber: 'DEVK900012',
      outputPath: outputRoot,
      format: 'mock',
      saveTrMetadata: true,
    });

    expect(result.results).toMatchObject({ success: 0, failed: 1 });
    const metadata = JSON.parse(
      await readFile(join(outputRoot, '.adt/tr/DEVK900012.json'), 'utf8'),
    );
    expect(metadata.import.materialization).toEqual({
      schemaVersion: 1,
      objects: [],
    });
  });
});
