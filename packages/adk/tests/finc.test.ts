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
    get: vi.fn().mockResolvedValue(INCLUDE_META),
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
  const ctx = {
    client: {
      adt: {
        functions: {
          groups: { fincludes },
        },
        activation: {
          activate: { post: vi.fn().mockResolvedValue({}) },
        },
      },
      services: {} as any,
      fetch: vi.fn(),
      clearETag: vi.fn(),
    } as any,
  } as unknown as AdkContext;
  return { ctx, fincludes };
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
    const obj = await AdkFunctionInclude.get('ZFG_DEMO', 'LZFG_DEMOF01', ctx);
    expect(fincludes.get).toHaveBeenCalledWith('ZFG_DEMO', 'LZFG_DEMOF01');
    expect(obj.name).toBe('LZFG_DEMOF01');
    expect(obj.groupName).toBe('ZFG_DEMO');
  });

  it('metadataSnapshot exposes the loaded include metadata document', async () => {
    const { ctx } = createCtx();
    const obj = await AdkFunctionInclude.get('ZFG_DEMO', 'LZFG_DEMOF01', ctx);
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

  it('AdkFunctionInclude.delete delegates to fincludes.delete with group and name', async () => {
    const { ctx, fincludes } = createCtx();
    await AdkFunctionInclude.delete('ZFG_DEMO', 'LZFG_DEMOF01', {}, ctx);
    expect(fincludes.delete).toHaveBeenCalledWith('ZFG_DEMO', 'LZFG_DEMOF01', {
      corrNr: undefined,
      lockHandle: undefined,
    });
  });
});
