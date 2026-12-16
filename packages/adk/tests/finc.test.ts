/**
 * ADK Function-Group Include Object Tests
 *
 * Unit tests for AdkFunctionInclude (FUGR/I): object URIs, factory
 * resolution, load/source delegation, metadata snapshot, and delete —
 * all with a mock ADT client so tests don't require a running SAP system.
 */

import { describe, it, expect, vi } from 'vitest';
import { AdkFunctionInclude } from '../src/objects/repository/fugr/finc/finc.model';
import type { AdkContext } from '../src/base/context';
import { FunctionInclude } from '../src/base/kinds';
import { getTypeForKind } from '../src/base/registry';
import { createAdkFactory } from '../src/factory';

const INCLUDE_META = {
  abapFunctionGroupInclude: {
    name: 'LZFG_DEMOF01',
    type: 'FUGR/I',
    description: 'Demo include',
    version: 'active',
    language: 'EN',
    sourceUri: 'source/main',
    link: [
      {
        rel: 'http://www.sap.com/adt/relations/versions',
        href: 'source/main/versions',
      },
    ],
  },
};

function createMockFincludesContract() {
  return {
    // Require both path arguments, like the real speci client: a
    // single-name GET cannot build the group-scoped URL and must fail.
    get: vi.fn(async (groupName: string, name: string) => {
      if (!groupName || !name) {
        throw new Error('fincludes.get requires groupName and name');
      }
      return INCLUDE_META;
    }),
    post: vi.fn().mockResolvedValue({}),
    put: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue(undefined),
    lock: vi.fn().mockResolvedValue({ handle: 'LOCK_ABC123' }),
    unlock: vi.fn().mockResolvedValue(undefined),
    source: {
      main: {
        get: vi.fn().mockResolvedValue('FORM demo_include.'),
        put: vi.fn().mockResolvedValue(undefined),
      },
    },
  };
}

function createCtx() {
  const fincludes = createMockFincludesContract();
  const objectstructure = vi
    .fn()
    .mockResolvedValue(
      [
        '<objectStructureElement type="FUGR/I" adtcore:name="LZFG_DEMOTOP"/>',
        '<objectStructureElement adtcore:name="SAPLZFG_DEMO" type="FUGR/I"/>',
        '<objectStructureElement type="FUGR/I" adtcore:name="LZFG_DEMOF01"/>',
        '<objectStructureElement type="FUGR/FF" adtcore:name="ZFM_DEMO_CALC"/>',
      ].join(''),
    );
  const ctx = {
    client: {
      adt: {
        functions: {
          groups: { fincludes, objectstructure },
        },
        activation: {
          activate: { post: vi.fn().mockResolvedValue({}) },
        },
      },
      services: {},
      fetch: vi.fn().mockResolvedValue(undefined),
      clearETag: vi.fn(),
    },
  } as unknown as AdkContext;
  return { ctx, fincludes, objectstructure };
}

describe('AdkFunctionInclude', () => {
  it('registers FUGR/I to the FunctionInclude kind', () => {
    expect(getTypeForKind(FunctionInclude)).toBe('FUGR/I');
  });

  it('objectUri constructs the nested lowercase include URI', () => {
    const { ctx } = createCtx();
    const obj = new AdkFunctionInclude(ctx, 'ZFG_DEMO', 'LZFG_DEMOF01');
    expect(obj.objectUri).toBe(
      '/sap/bc/adt/functions/groups/zfg_demo/includes/lzfg_demof01',
    );
    expect(obj.collectionUri).toBe(
      '/sap/bc/adt/functions/groups/zfg_demo/includes',
    );
    expect(obj.groupName).toBe('ZFG_DEMO');
  });

  it('objectUri percent-encodes namespaced group and include names', () => {
    const { ctx } = createCtx();
    const obj = new AdkFunctionInclude(ctx, '/DEMO/FG_DEMO', '/DEMO/LFGF01');
    expect(obj.objectUri).toBe(
      '/sap/bc/adt/functions/groups/%2Fdemo%2Ffg_demo/includes/%2Fdemo%2Flfgf01',
    );
  });

  it('factory resolves FUGR/I to AdkFunctionInclude carrying the group', () => {
    const { ctx } = createCtx();
    const factory = createAdkFactory(ctx);
    const obj = factory.getWithData(
      {
        name: '/DEMO/LFGF01',
        type: 'FUGR/I',
        _groupName: '/DEMO/FG_DEMO',
      },
      'FUGR/I',
    ) as AdkFunctionInclude;
    expect(obj).toBeInstanceOf(AdkFunctionInclude);
    expect(obj.groupName).toBe('/DEMO/FG_DEMO');
    expect(obj.objectUri).toBe(
      '/sap/bc/adt/functions/groups/%2Fdemo%2Ffg_demo/includes/%2Fdemo%2Flfgf01',
    );
  });

  it('AdkFunctionInclude.get loads metadata via fincludes.get with group and name', async () => {
    const { ctx, fincludes } = createCtx();
    const obj = await AdkFunctionInclude.get({
      groupName: 'ZFG_DEMO',
      name: 'LZFG_DEMOF01',
      ctx,
    });
    expect(fincludes.get).toHaveBeenCalledWith('ZFG_DEMO', 'LZFG_DEMOF01');
    expect(obj.name).toBe('LZFG_DEMOF01');
    expect(obj.groupName).toBe('ZFG_DEMO');
  });

  it('metadataSnapshot exposes the loaded include metadata document', async () => {
    const { ctx } = createCtx();
    const obj = await AdkFunctionInclude.get({
      groupName: 'ZFG_DEMO',
      name: 'LZFG_DEMOF01',
      ctx,
    });
    expect(obj.metadataSnapshot()).toMatchObject({
      name: 'LZFG_DEMOF01',
      type: 'FUGR/I',
      sourceUri: 'source/main',
    });
  });

  it('getSource reads the nested source/main endpoint with group and name', async () => {
    const { ctx, fincludes } = createCtx();
    const obj = new AdkFunctionInclude(ctx, 'ZFG_DEMO', 'LZFG_DEMOF01');
    await expect(obj.getSource()).resolves.toBe('FORM demo_include.');
    expect(fincludes.source.main.get).toHaveBeenCalledWith(
      'ZFG_DEMO',
      'LZFG_DEMOF01',
    );
  });

  it('fails closed when no parent group name is known', async () => {
    const { ctx } = createCtx();
    const obj = new AdkFunctionInclude(ctx, 'LZFG_DEMOF01');
    expect(() => obj.objectUri).toThrow(/no parent function group name/);
    await expect(obj.getSource()).rejects.toThrow(
      /no parent function group name/,
    );
    await expect(obj.load()).rejects.toThrow(/no parent function group name/);
  });

  it('saveMainSource invalidates the cached source', async () => {
    const { ctx, fincludes } = createCtx();
    fincludes.source.main.get
      .mockResolvedValueOnce('OLD SOURCE')
      .mockResolvedValueOnce('NEW SOURCE');
    const obj = new AdkFunctionInclude(ctx, 'ZFG_DEMO', 'LZFG_DEMOF01');
    await expect(obj.getSource()).resolves.toBe('OLD SOURCE');
    await obj.saveMainSource('NEW SOURCE');
    await expect(obj.getSource()).resolves.toBe('NEW SOURCE');
    expect(fincludes.source.main.get).toHaveBeenCalledTimes(2);
  });

  it('listInGroup discovers custom includes excluding TOP/SAPL', async () => {
    const { ctx, objectstructure } = createCtx();
    await expect(
      AdkFunctionInclude.listInGroup('ZFG_DEMO', ctx),
    ).resolves.toEqual(['lzfg_demof01']);
    expect(objectstructure).toHaveBeenCalledWith('ZFG_DEMO');
  });

  it('create POSTs the skeleton through the options-object API', async () => {
    const { ctx, fincludes } = createCtx();
    // First existence check reports 404 so save() takes the POST path;
    // later reads resolve the created metadata.
    fincludes.get.mockRejectedValueOnce(new Error('404 Not Found'));
    const include = await AdkFunctionInclude.create({
      groupName: 'zfg_demo',
      name: 'lzfg_demof01',
      description: 'Demo include',
      transport: 'DEVK900101',
      ctx,
    });
    expect(include.name).toBe('LZFG_DEMOF01');
    expect(include.groupName).toBe('ZFG_DEMO');
    expect(fincludes.post).toHaveBeenCalledWith(
      'ZFG_DEMO',
      { corrNr: 'DEVK900101' },
      {
        abapFunctionGroupInclude: {
          name: 'LZFG_DEMOF01',
          type: 'FUGR/I',
          description: 'Demo include',
        },
      },
    );
    // The post-create metadata comparison must use the same
    // group-scoped GET as load() (both path arguments).
    expect(fincludes.get).toHaveBeenCalledWith('ZFG_DEMO', 'LZFG_DEMOF01');
  });

  it('exists returns false only for a confirmed not-found', async () => {
    const { ctx, fincludes } = createCtx();
    fincludes.get.mockRejectedValueOnce(new Error('404 Not Found'));
    await expect(
      AdkFunctionInclude.exists({
        groupName: 'ZFG_DEMO',
        name: 'LZFG_DEMOF01',
        ctx,
      }),
    ).resolves.toBe(false);

    fincludes.get.mockRejectedValueOnce(new Error('403 Forbidden'));
    await expect(
      AdkFunctionInclude.exists({
        groupName: 'ZFG_DEMO',
        name: 'LZFG_DEMOF01',
        ctx,
      }),
    ).rejects.toThrow(/403/);
  });

  it('delete with an empty group fails closed without dispatching', async () => {
    const { ctx, fincludes } = createCtx();
    await expect(
      AdkFunctionInclude.delete({
        groupName: '',
        name: 'LZFG_DEMOF01',
        ctx,
      }),
    ).rejects.toThrow(/no parent function group name/);
    expect(fincludes.delete).not.toHaveBeenCalled();
  });

  it('AdkFunctionInclude.delete delegates to fincludes.delete with group and name', async () => {
    const { ctx, fincludes } = createCtx();
    await AdkFunctionInclude.delete({
      groupName: 'ZFG_DEMO',
      name: 'LZFG_DEMOF01',
      ctx,
    });
    expect(fincludes.delete).toHaveBeenCalledWith('ZFG_DEMO', 'LZFG_DEMOF01', {
      corrNr: undefined,
      lockHandle: undefined,
    });
  });
});
