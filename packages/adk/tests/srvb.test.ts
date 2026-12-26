/**
 * ADK Service Binding (SRVB) Tests
 *
 * Unit tests for AdkServiceBinding — mirrors the structure of srvd.test.ts.
 * Verifies object URIs, metadata fetch, create/delete, publish/unpublish,
 * and lock/unlock delegation using a mock ADT client.
 */

import { describe, it, expect, vi } from 'vitest';
import { AdkServiceBinding } from '../src/objects/repository/srvb/srvb.model';
import type { AdkContext } from '../src/base/context';

// ── helpers ──────────────────────────────────────────────────────────────────

function createMockLockService() {
  return {
    lock: vi.fn().mockResolvedValue({ handle: 'LOCK_SRVB_1' }),
    unlock: vi.fn().mockResolvedValue(undefined),
  };
}

const DEFAULT_GET_RESULT = { meta: true };

function createMockBindingsContract(getResult: unknown = DEFAULT_GET_RESULT) {
  return {
    get: vi.fn().mockResolvedValue(getResult),
    post: vi.fn().mockResolvedValue({}),
    put: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue(undefined),
    publish: vi.fn().mockResolvedValue(undefined),
    unpublish: vi.fn().mockResolvedValue(undefined),
  };
}

function createCtx(
  getResult: unknown = DEFAULT_GET_RESULT,
  lockService?: ReturnType<typeof createMockLockService>,
) {
  const bindings = createMockBindingsContract(getResult);
  const ctx = {
    client: {
      adt: {
        businessservices: { bindings },
        activation: {
          activate: { post: vi.fn().mockResolvedValue({}) },
        },
      },
      services: {} as any,
    } as any,
    lockService: lockService ?? createMockLockService(),
  } as unknown as AdkContext;
  return { ctx, bindings };
}

// ── AdkServiceBinding ────────────────────────────────────────────────────────

describe('AdkServiceBinding', () => {
  describe('objectUri', () => {
    it('constructs lowercase SRVB URI', () => {
      const { ctx } = createCtx();
      const obj = new AdkServiceBinding(ctx, 'ZUI_MOCK_SRVB');
      expect(obj.objectUri).toBe(
        '/sap/bc/adt/businessservices/bindings/zui_mock_srvb',
      );
    });

    it('upper-cases the name on construction', () => {
      const { ctx } = createCtx();
      const obj = new AdkServiceBinding(ctx, 'zui_mock_srvb');
      expect(obj.name).toBe('ZUI_MOCK_SRVB');
    });

    it('exposes static and instance kind', () => {
      expect(AdkServiceBinding.kind).toBe('ServiceBinding');
      const { ctx } = createCtx();
      expect(new AdkServiceBinding(ctx, 'X').kind).toBe('ServiceBinding');
    });
  });

  describe('factory hydration', () => {
    it('keeps flat metadata projections available without marking them loaded', () => {
      const { ctx } = createCtx();
      const obj = new AdkServiceBinding(ctx, {
        name: 'ZUI_MOCK_SRVB',
        description: 'AFF-deserialized binding',
        masterLanguage: 'EN',
        bindingType: 'ODATA V4',
        bindingTypeCategory: 'ui',
        services: [{ name: 'SRVD_HOME', versions: [] }],
      });

      expect(obj.description).toBe('AFF-deserialized binding');
      expect(obj.originalLanguage).toBe('EN');
      expect(obj.bindingType).toBe('ODATA V4');
      expect(obj.bindingTypeCategory).toBe('ui');
      expect(obj.services).toEqual([{ name: 'SRVD_HOME', versions: [] }]);
      expect(obj.metadataSnapshot()).toBeUndefined();
      expect(() => obj.dataSync).toThrow('not loaded');
    });

    it('exposes nested ADT binding fields and abapLanguageVersion', () => {
      const { ctx } = createCtx();
      const obj = new AdkServiceBinding(ctx, {
        serviceBinding: {
          name: 'ZUI_MOCK_SRVB',
          type: 'SRVB/SVB',
          masterLanguage: 'EN',
          abapLanguageVersion: 'cloudDevelopment',
          binding: { type: 'ODATA V4', category: 'webApi' },
        },
      });

      expect(obj.abapLanguageVersion).toBe('cloudDevelopment');
      expect(obj.bindingType).toBe('ODATA V4');
      expect(obj.bindingTypeCategory).toBe('webApi');
    });
  });

  describe('optional metadata getters', () => {
    it('returns undefined (never empty string) when evidence is absent', () => {
      const { ctx } = createCtx();
      const obj = new AdkServiceBinding(ctx, {
        name: 'ZUI_MOCK_SRVB',
        description: 'AFF-deserialized binding',
      });

      expect(obj.originalLanguage).toBeUndefined();
      expect(obj.abapLanguageVersion).toBeUndefined();
      expect(obj.bindingType).toBeUndefined();
      expect(obj.bindingTypeCategory).toBeUndefined();
      expect(obj.package).toBeUndefined();
    });

    it('trims package evidence and returns undefined when blank', () => {
      const { ctx } = createCtx();
      const blank = new AdkServiceBinding(ctx, {
        name: 'ZUI_MOCK_SRVB',
        packageRef: { name: '   ' },
      });
      expect(blank.package).toBeUndefined();

      const padded = new AdkServiceBinding(ctx, {
        name: 'ZUI_MOCK_SRVB',
        packageRef: { name: ' ZPACKAGE ' },
      });
      expect(padded.package).toBe('ZPACKAGE');
    });
  });

  describe('getMetadata', () => {
    it('calls businessservices.bindings.get with object name', async () => {
      const { ctx, bindings } = createCtx({ foo: 'bar' });
      const obj = new AdkServiceBinding(ctx, 'ZUI_MOCK_SRVB');
      const meta = await obj.getMetadata();
      expect(meta).toEqual({ foo: 'bar' });
      expect(bindings.get).toHaveBeenCalledWith('ZUI_MOCK_SRVB');
    });

    it('getSource returns empty string (metadata-only object)', async () => {
      const { ctx } = createCtx();
      const obj = new AdkServiceBinding(ctx, 'ZUI_MOCK_SRVB');
      expect(await obj.getSource()).toBe('');
    });
  });

  describe('static get', () => {
    it('returns instance with metadataSnapshot() populated from serviceBinding envelope', async () => {
      const inner = {
        name: 'ZUI_MOCK_SRVB',
        type: 'SRVB/SVB',
        description: 'Mock binding',
      };
      const { ctx, bindings } = createCtx({ serviceBinding: inner });
      const obj = await AdkServiceBinding.get('ZUI_MOCK_SRVB', ctx);
      expect(bindings.get).toHaveBeenCalledWith('ZUI_MOCK_SRVB');
      expect(obj.metadataSnapshot()).toEqual(inner);
    });

    it('exposes undefined metadataSnapshot when envelope key is missing', async () => {
      const { ctx } = createCtx({ meta: true });
      const obj = await AdkServiceBinding.get('ZUI_MOCK_SRVB', ctx);
      expect(obj.metadataSnapshot()).toBeUndefined();
    });

    it('exposes undefined metadataSnapshot when inner binding metadata is empty', async () => {
      const { ctx } = createCtx({ serviceBinding: {} });
      const obj = await AdkServiceBinding.get('ZUI_MOCK_SRVB', ctx);
      expect(obj.metadataSnapshot()).toBeUndefined();
    });

    it('rejects when binding does not exist', async () => {
      const { ctx, bindings } = createCtx();
      bindings.get.mockRejectedValue(new Error('not found'));
      await expect(AdkServiceBinding.get('ZUI_MISSING', ctx)).rejects.toThrow(
        'not found',
      );
    });
  });

  describe('create', () => {
    it('POSTs with SRVB/SVB payload', async () => {
      const { ctx, bindings } = createCtx();
      await AdkServiceBinding.create(
        'ZUI_MOCK_SRVB',
        'Mock SRVB',
        'ZTEST',
        { transport: 'DEVK900001' },
        ctx,
      );
      expect(bindings.post).toHaveBeenCalledTimes(1);
      const [query, body] = bindings.post.mock.calls[0];
      expect(query).toEqual({ corrNr: 'DEVK900001' });
      expect(body.serviceBinding).toMatchObject({
        name: 'ZUI_MOCK_SRVB',
        type: 'SRVB/SVB',
        description: 'Mock SRVB',
        packageRef: expect.objectContaining({ name: 'ZTEST' }),
      });
    });
  });

  describe('lock', () => {
    it('delegates to lockService with SRVB type', async () => {
      const lockService = createMockLockService();
      const { ctx } = createCtx({}, lockService);
      const obj = new AdkServiceBinding(ctx, 'ZUI_MOCK_SRVB');
      const handle = await obj.lock('DEVK900001');
      expect(lockService.lock).toHaveBeenCalledWith(
        '/sap/bc/adt/businessservices/bindings/zui_mock_srvb',
        expect.objectContaining({
          objectName: 'ZUI_MOCK_SRVB',
          objectType: 'SRVB',
          transport: 'DEVK900001',
        }),
      );
      expect(handle.handle).toBe('LOCK_SRVB_1');
    });

    it('throws when no lockService in context', async () => {
      const { ctx } = createCtx();
      (ctx as any).lockService = undefined;
      const obj = new AdkServiceBinding(ctx, 'ZUI_MOCK_SRVB');
      await expect(obj.lock()).rejects.toThrow('Lock not available');
    });
  });

  describe('unlock', () => {
    it('delegates to lockService.unlock', async () => {
      const lockService = createMockLockService();
      const { ctx } = createCtx({}, lockService);
      const obj = new AdkServiceBinding(ctx, 'ZUI_MOCK_SRVB');
      await obj.unlock('LH1');
      expect(lockService.unlock).toHaveBeenCalledWith(
        '/sap/bc/adt/businessservices/bindings/zui_mock_srvb',
        { lockHandle: 'LH1' },
      );
    });
  });

  describe('publish / unpublish', () => {
    it('publish delegates to bindings.publish', async () => {
      const { ctx, bindings } = createCtx();
      await AdkServiceBinding.publish('ZUI_MOCK_SRVB', ctx);
      expect(bindings.publish).toHaveBeenCalledWith('ZUI_MOCK_SRVB');
    });

    it('unpublish delegates to bindings.unpublish', async () => {
      const { ctx, bindings } = createCtx();
      await AdkServiceBinding.unpublish('ZUI_MOCK_SRVB', ctx);
      expect(bindings.unpublish).toHaveBeenCalledWith('ZUI_MOCK_SRVB');
    });
  });

  describe('delete', () => {
    it('calls bindings.delete with transport param', async () => {
      const { ctx, bindings } = createCtx();
      await AdkServiceBinding.delete(
        'ZUI_MOCK_SRVB',
        { transport: 'DEVK900001' },
        ctx,
      );
      expect(bindings.delete).toHaveBeenCalledWith('ZUI_MOCK_SRVB', {
        corrNr: 'DEVK900001',
      });
    });
  });
});
