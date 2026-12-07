import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAdtAdapter,
  createAdtClient,
  registerAdtBeforeRequestHook,
} from '../src/index';

describe('ADT client pre-dispatch hooks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs the global guard before any network request', async () => {
    const marker = new Error('denied before dispatch');
    const release = registerAdtBeforeRequestHook(() => {
      throw marker;
    });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    try {
      const client = createAdtClient({
        baseUrl: 'https://sap.example.test',
        username: 'test',
        password: 'test',
      });

      await expect(
        client.fetch('/sap/bc/adt/example', { method: 'PUT' }),
      ).rejects.toBe(marker);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      release();
    }
  });
  it('also covers direct shared-adapter consumers', async () => {
    const marker = new Error('denied before dispatch');
    const release = registerAdtBeforeRequestHook(() => {
      throw marker;
    });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    try {
      const adapter = createAdtAdapter({
        baseUrl: 'https://sap.example.test',
        username: 'test',
        password: 'test',
      });
      await expect(
        adapter.request({ method: 'PUT', url: '/sap/bc/adt/example' }),
      ).rejects.toBe(marker);
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      release();
    }
  });
});
