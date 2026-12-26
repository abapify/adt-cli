/**
 * ADK BAdI / Enhancement Implementation (ENHO/XHH) Tests
 *
 * Mirrors the bdef test structure — verifies object URI construction,
 * source read/write, create/delete, and lock/unlock delegation using a
 * mock ADT client.
 */

import { describe, it, expect, vi } from 'vitest';
import { AdkBadi } from '../src/objects/repository/badi/badi.model';
import type { AdkContext } from '../src/base/context';
import { createAdkFactory } from '../src/factory';

// ── helpers ──────────────────────────────────────────────────────────────────

function createMockLockService() {
  return {
    lock: vi.fn().mockResolvedValue({ handle: 'LOCK_BADI_1' }),
    unlock: vi.fn().mockResolvedValue(undefined),
  };
}

function createMockBadiContract(getResult: unknown = '') {
  return {
    get: vi.fn().mockResolvedValue({}),
    post: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue(undefined),
    source: {
      main: {
        get: vi.fn().mockResolvedValue(getResult),
        put: vi.fn().mockResolvedValue(undefined),
      },
    },
  };
}

function createCtx(
  sourceResult: unknown = '',
  lockService?: ReturnType<typeof createMockLockService>,
) {
  const enhoxhh = createMockBadiContract(sourceResult);
  const ctx = {
    client: {
      adt: {
        enhancements: { enhoxhh },
        activation: {
          activate: { post: vi.fn().mockResolvedValue({}) },
        },
      },
      services: {
        enhancementImplementations: {
          get: vi.fn().mockResolvedValue({
            response: {
              enhancementImplementation: {
                name: 'ZE_MY_BADI',
                type: 'ENHO/XHH',
                description: 'Mock BAdI implementation',
                packageRef: { name: 'ZTEST' },
                link: [
                  {
                    href: '/sap/bc/adt/enhancements/enhoxhh/ze_my_badi/versions',
                    rel: 'http://www.sap.com/adt/relations/versions',
                  },
                ],
              },
            },
            collectionUri: '/sap/bc/adt/discovered/enhoxhh',
            objectUri: '/sap/bc/adt/discovered/enhoxhh/ze_my_badi',
          }),
        },
      } as any,
    } as any,
    lockService: lockService ?? createMockLockService(),
  } as unknown as AdkContext;
  return { ctx, enhoxhh };
}

// ── AdkBadi ─────────────────────────────────────────────────────────────────

describe('AdkBadi (ENHO/XHH)', () => {
  describe('objectUri', () => {
    it('constructs lowercase ENHO URI', () => {
      const { ctx } = createCtx();
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');
      expect(obj.objectUri).toBe('/sap/bc/adt/enhancements/enhoxhh/ze_my_badi');
    });

    it('upper-cases the name on construction', () => {
      const { ctx } = createCtx();
      const obj = new AdkBadi(ctx, 'ze_my_badi');
      expect(obj.name).toBe('ZE_MY_BADI');
    });

    it('exposes static and instance kind', () => {
      expect(AdkBadi.kind).toBe('Badi');
      const { ctx } = createCtx();
      expect(new AdkBadi(ctx, 'X').kind).toBe('Badi');
    });
  });

  describe('factory preloaded-data contract', () => {
    const inner = {
      name: 'ZE_MY_BADI',
      type: 'ENHO/XHH',
      description: 'Validated BAdI metadata',
      packageRef: { name: 'ZTEST' },
      link: {
        href: '/sap/bc/adt/enhancements/enhoxhh/ze_my_badi/versions',
        rel: 'http://www.sap.com/adt/relations/versions',
      },
    };

    it.each(['getWithData', 'constructor'] as const)(
      'hydrates only a validated enhancementImplementation envelope via %s',
      (path) => {
        const { ctx } = createCtx();
        const data = { enhancementImplementation: inner };
        const obj =
          path === 'getWithData'
            ? (createAdkFactory(ctx).getWithData(data, 'ENHO') as AdkBadi)
            : new AdkBadi(ctx, data);

        expect(obj.name).toBe('ZE_MY_BADI');
        expect(obj.metadataSnapshot()).toMatchObject({
          name: 'ZE_MY_BADI',
          type: 'ENHO/XHH',
          description: 'Validated BAdI metadata',
          packageRef: { name: 'ZTEST' },
        });
        expect(obj.metadataSnapshot()?.['links']).toEqual([inner.link]);
        expect(obj.dataSync.type).toBe('ENHO/XHH');
        expect(obj.description).toBe('Validated BAdI metadata');
        expect(obj.package).toBe('ZTEST');
      },
    );

    it('derives the object name from a validated envelope when the outer name is blank', () => {
      const { ctx } = createCtx();
      const obj = createAdkFactory(ctx).getWithData(
        { name: '  ', enhancementImplementation: inner },
        'ENHO',
      ) as AdkBadi;

      expect(obj.name).toBe('ZE_MY_BADI');
      expect(obj.dataSync.type).toBe('ENHO/XHH');
    });

    it('ignores partial abapGit data as typed loaded state', () => {
      const { ctx } = createCtx();
      const partial = {
        name: 'ZE_MY_BADI',
        description: 'abapGit enhancement metadata',
        tool: 'BADI_IMPL',
        spotName: 'ZE_SPOT',
        badiName: 'ZE_BADI',
        implClass: 'ZCL_IMPL',
      };

      const obj = createAdkFactory(ctx).getWithData(partial, 'ENHO') as AdkBadi;

      expect(obj.name).toBe('ZE_MY_BADI');
      expect(obj.metadataSnapshot()).toBeUndefined();
      expect(() => obj.dataSync).toThrow('not loaded');
      // Partial deserialization input does not become authoritative metadata.
      expect(obj.type).toBeUndefined();
      expect(obj.package).toBe('');
    });

    it('fails closed for an enhancementImplementation envelope missing package evidence', () => {
      const { ctx } = createCtx();

      expect(() =>
        createAdkFactory(ctx).getWithData(
          {
            enhancementImplementation: {
              name: 'ZE_MY_BADI',
              type: 'ENHO/XHH',
              description: 'Missing package',
            },
          },
          'ENHO',
        ),
      ).toThrow('incomplete or mismatched ENHO/XHH metadata');
    });

    it('rejects a non-XHH enhancement subtype instead of preloading it', () => {
      const { ctx } = createCtx();

      expect(() =>
        createAdkFactory(ctx).getWithData(
          {
            enhancementImplementation: {
              name: 'ZE_MY_BADI',
              type: 'ENHO/XB',
              packageRef: { name: 'ZTEST' },
            },
          },
          'ENHO',
        ),
      ).toThrow("unsupported subtype 'ENHO/XB'");
    });
  });

  describe('load', () => {
    it('loads exact ENHO/XHH metadata through the discovery-mediated service', async () => {
      const { ctx } = createCtx();
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');

      await obj.load();

      expect(
        ctx.client.services.enhancementImplementations.get,
      ).toHaveBeenCalledWith('ZE_MY_BADI');
      expect(obj.objectUri).toBe('/sap/bc/adt/discovered/enhoxhh/ze_my_badi');
      expect(obj.type).toBe('ENHO/XHH');
      expect(obj.description).toBe('Mock BAdI implementation');
      expect(obj.package).toBe('ZTEST');
      expect(obj.metadataSnapshot()).toMatchObject({
        type: 'ENHO/XHH',
        description: 'Mock BAdI implementation',
        packageRef: { name: 'ZTEST' },
      });
      expect(obj.metadataSnapshot()?.['links']).toHaveLength(1);
    });

    it('rejects metadata for a different object name', async () => {
      const { ctx } = createCtx();
      vi.mocked(
        ctx.client.services.enhancementImplementations.get,
      ).mockResolvedValueOnce({
        response: {
          enhancementImplementation: {
            name: 'ZE_OTHER_BADI',
            type: 'ENHO/XHH',
            description: 'Wrong object',
            packageRef: { name: 'ZTEST' },
          },
        },
        collectionUri: '/sap/bc/adt/discovered/enhoxhh',
        objectUri: '/sap/bc/adt/discovered/enhoxhh/ze_other_badi',
      });
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');

      await expect(obj.load()).rejects.toThrow('incomplete or mismatched');
      expect(obj.metadataSnapshot()).toBeUndefined();
    });

    it('accepts a missing or blank adtcore:description as empty', async () => {
      const { ctx } = createCtx();
      vi.mocked(
        ctx.client.services.enhancementImplementations.get,
      ).mockResolvedValueOnce({
        response: {
          enhancementImplementation: {
            name: 'ZE_MY_BADI',
            type: 'ENHO/XHH',
            packageRef: { name: 'ZTEST' },
          },
        },
        collectionUri: '/sap/bc/adt/discovered/enhoxhh',
        objectUri: '/sap/bc/adt/discovered/enhoxhh/ze_my_badi',
      });
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');

      await obj.load();

      expect(obj.metadataSnapshot()).toMatchObject({
        name: 'ZE_MY_BADI',
        type: 'ENHO/XHH',
        description: '',
        packageRef: { name: 'ZTEST' },
      });
      // Once loaded, a blank adtcore:description stays blank instead of
      // falling back to the object name (review thread PRRT_...sYJO).
      expect(obj.description).toBe('');
    });

    it('keeps a blank-string description empty instead of throwing', async () => {
      const { ctx } = createCtx();
      vi.mocked(
        ctx.client.services.enhancementImplementations.get,
      ).mockResolvedValueOnce({
        response: {
          enhancementImplementation: {
            name: 'ZE_MY_BADI',
            type: 'ENHO/XHH',
            description: '   ',
            packageRef: { name: 'ZTEST' },
          },
        },
        collectionUri: '/sap/bc/adt/discovered/enhoxhh',
        objectUri: '/sap/bc/adt/discovered/enhoxhh/ze_my_badi',
      });
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');

      await obj.load();

      expect(obj.metadataSnapshot()).toMatchObject({ description: '' });
      // A whitespace-only loaded description also stays blank on the getter.
      expect(obj.description).toBe('');
    });

    it('normalizes a singleton metadata link', async () => {
      const { ctx } = createCtx();
      const link = {
        href: '/sap/bc/adt/enhancements/enhoxhh/ze_my_badi/versions',
        rel: 'http://www.sap.com/adt/relations/versions',
      };
      vi.mocked(
        ctx.client.services.enhancementImplementations.get,
      ).mockResolvedValueOnce({
        response: {
          enhancementImplementation: {
            name: 'ZE_MY_BADI',
            type: 'ENHO/XHH',
            description: 'Mock BAdI implementation',
            packageRef: { name: 'ZTEST' },
            link,
          },
        },
        collectionUri: '/sap/bc/adt/discovered/enhoxhh',
        objectUri: '/sap/bc/adt/discovered/enhoxhh/ze_my_badi',
      });
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');

      await obj.load();

      expect(obj.metadataSnapshot()?.['links']).toEqual([link]);
    });

    it('fails closed when response subtype evidence is not ENHO/XHH', async () => {
      const { ctx } = createCtx();
      vi.mocked(
        ctx.client.services.enhancementImplementations.get,
      ).mockResolvedValueOnce({
        response: {
          enhancementImplementation: {
            name: 'ZE_MY_BADI',
            type: 'ENHO/XHB',
            description: 'Wrong subtype',
            packageRef: { name: 'ZTEST' },
          },
        },
        collectionUri: '/sap/bc/adt/discovered/enhoxhh',
        objectUri: '/sap/bc/adt/discovered/enhoxhh/ze_my_badi',
      });
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');

      await expect(obj.load()).rejects.toMatchObject({
        code: 'ENHO_SUBTYPE_UNSUPPORTED',
      });
      expect(obj.metadataSnapshot()).toBeUndefined();
    });

    it.each(['' as never, '   ' as never])(
      'fails closed with the untyped mismatch error when subtype evidence is absent or blank (%j)',
      async (blankType) => {
        const { ctx } = createCtx();
        vi.mocked(
          ctx.client.services.enhancementImplementations.get,
        ).mockResolvedValueOnce({
          response: {
            enhancementImplementation: {
              name: 'ZE_MY_BADI',
              type: blankType,
              description: 'Missing subtype evidence',
              packageRef: { name: 'ZTEST' },
            },
          },
          collectionUri: '/sap/bc/adt/discovered/enhoxhh',
          objectUri: '/sap/bc/adt/discovered/enhoxhh/ze_my_badi',
        });
        const obj = new AdkBadi(ctx, 'ZE_MY_BADI');

        await expect(obj.load()).rejects.toThrow('incomplete or mismatched');
        expect(obj.metadataSnapshot()).toBeUndefined();
      },
    );
  });

  describe('getSource', () => {
    it('delegates to enhoxhh.source.main.get', async () => {
      const { ctx, enhoxhh } = createCtx('CLASS lcl_badi_impl ...\n');
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');
      const src = await obj.getSource();
      expect(src).toContain('lcl_badi_impl');
      expect(enhoxhh.source.main.get).toHaveBeenCalledWith('ZE_MY_BADI');
    });
  });

  describe('saveMainSource', () => {
    it('PUTs via source.main.put with query + body', async () => {
      const { ctx, enhoxhh } = createCtx();
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');
      await obj.saveMainSource('new source', {
        lockHandle: 'LH1',
        transport: 'DEVK900001',
      });
      expect(enhoxhh.source.main.put).toHaveBeenCalledWith(
        'ZE_MY_BADI',
        { lockHandle: 'LH1', corrNr: 'DEVK900001' },
        'new source',
      );
    });
  });

  describe('create', () => {
    it('POSTs with ENHO/XHH envelope', async () => {
      const { ctx, enhoxhh } = createCtx();
      await AdkBadi.create(
        'ZE_MY_BADI',
        'Mock BAdI',
        'ZTEST',
        { transport: 'DEVK900001' },
        ctx,
      );
      expect(enhoxhh.post).toHaveBeenCalledTimes(1);
      const [query, body] = enhoxhh.post.mock.calls[0];
      expect(query).toEqual({ corrNr: 'DEVK900001' });
      expect(body.enhancementImplementation).toMatchObject({
        name: 'ZE_MY_BADI',
        type: 'ENHO/XHH',
        description: 'Mock BAdI',
        packageRef: expect.objectContaining({ name: 'ZTEST' }),
      });
    });
  });

  describe('lock', () => {
    it('delegates to lockService with ENHO type', async () => {
      const lockService = createMockLockService();
      const { ctx } = createCtx('', lockService);
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');
      const handle = await obj.lock('DEVK900001');
      expect(lockService.lock).toHaveBeenCalledWith(
        '/sap/bc/adt/enhancements/enhoxhh/ze_my_badi',
        expect.objectContaining({
          objectName: 'ZE_MY_BADI',
          objectType: 'ENHO',
          transport: 'DEVK900001',
        }),
      );
      expect(handle.handle).toBe('LOCK_BADI_1');
    });

    it('throws when no lockService in context', async () => {
      const { ctx } = createCtx();
      (ctx as any).lockService = undefined;
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');
      await expect(obj.lock()).rejects.toThrow('Lock not available');
    });
  });

  describe('write URI stability', () => {
    it('keeps lock, unlock, and activation on the static write URI after discovery load', async () => {
      const lockService = createMockLockService();
      const { ctx } = createCtx('', lockService);
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');
      await obj.load();

      await obj.lock('DEVK900001');
      await obj.unlock('LOCK_BADI_1');
      await obj.activate();

      const staticUri = '/sap/bc/adt/enhancements/enhoxhh/ze_my_badi';
      expect(lockService.lock).toHaveBeenCalledWith(
        staticUri,
        expect.objectContaining({ objectName: 'ZE_MY_BADI' }),
      );
      expect(lockService.unlock).toHaveBeenCalledWith(staticUri, {
        lockHandle: 'LOCK_BADI_1',
      });
      expect(ctx.client.adt.activation.activate.post).toHaveBeenCalledWith(
        {},
        {
          objectReferences: {
            objectReference: [{ uri: staticUri, name: 'ZE_MY_BADI' }],
          },
        },
      );
    });
  });

  describe('unlock', () => {
    it('delegates to lockService.unlock', async () => {
      const lockService = createMockLockService();
      const { ctx } = createCtx('', lockService);
      const obj = new AdkBadi(ctx, 'ZE_MY_BADI');
      await obj.unlock('LH1');
      expect(lockService.unlock).toHaveBeenCalledWith(
        '/sap/bc/adt/enhancements/enhoxhh/ze_my_badi',
        { lockHandle: 'LH1' },
      );
    });
  });

  describe('delete', () => {
    it('calls enhoxhh.delete with transport + lockHandle', async () => {
      const { ctx, enhoxhh } = createCtx();
      await AdkBadi.delete(
        'ZE_MY_BADI',
        { transport: 'DEVK900001', lockHandle: 'LH9' },
        ctx,
      );
      expect(enhoxhh.delete).toHaveBeenCalledWith('ZE_MY_BADI', {
        corrNr: 'DEVK900001',
        lockHandle: 'LH9',
      });
    });
  });
});
