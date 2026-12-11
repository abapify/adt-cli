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

  it('runs the guard again for a SAML re-authentication retry dispatch', async () => {
    const hook = vi.fn();
    const release = registerAdtBeforeRequestHook(hook);
    let fetchCount = 0;
    const fetch = vi.fn().mockImplementation(() => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return Promise.resolve(
          new Response('<html><form>SAMLRequest</form></html>', {
            headers: { 'content-type': 'text/html' },
          }),
        );
      }
      return Promise.resolve(
        new Response('reauthenticated', {
          headers: { 'content-type': 'text/plain' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetch);

    try {
      const adapter = createAdtAdapter({
        baseUrl: 'https://sap.example.test',
        cookieHeader: 'sap-session=expired',
        onSessionExpired: async () => 'sap-session=refreshed',
      });

      await expect(
        adapter.request({ method: 'GET', url: '/sap/bc/adt/example' }),
      ).resolves.toBe('reauthenticated');
      expect(hook).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenCalledTimes(2);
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

  it('does not skip later hooks when an earlier async hook is released', async () => {
    let startFirst!: () => void;
    let finishFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      startFirst = resolve;
    });
    const firstCanFinish = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const releaseFirst = registerAdtBeforeRequestHook(async () => {
      startFirst();
      await firstCanFinish;
    });
    const secondHook = vi.fn();
    const releaseSecond = registerAdtBeforeRequestHook(secondHook);
    const fetch = vi.fn(
      async () =>
        new Response('ok', { headers: { 'content-type': 'text/plain' } }),
    );
    vi.stubGlobal('fetch', fetch);

    try {
      const adapter = createAdtAdapter({
        baseUrl: 'https://sap.example.test',
        username: 'test',
        password: 'test',
      });
      const pending = adapter.request({
        method: 'GET',
        url: '/sap/bc/adt/example',
      });
      await firstStarted;
      releaseFirst();
      finishFirst();
      await pending;

      expect(secondHook).toHaveBeenCalledOnce();
    } finally {
      releaseFirst();
      releaseSecond();
    }
  });

  it('preserves the exact materialized URL for guard decisions', async () => {
    const seen: string[] = [];
    const release = registerAdtBeforeRequestHook((options) => {
      seen.push(options.url);
    });
    const fetch = vi.fn(
      async () =>
        new Response('ok', { headers: { 'content-type': 'text/plain' } }),
    );
    vi.stubGlobal('fetch', fetch);

    try {
      const adapter = createAdtAdapter({
        baseUrl: 'https://urluser:urlsecret@sap.example.test',
        username: 'test',
        password: 'test',
      });
      await adapter.request({ method: 'GET', url: '/sap/bc/adt/example' });

      expect(seen).toEqual([
        'https://urluser:urlsecret@sap.example.test/sap/bc/adt/example',
      ]);
    } finally {
      release();
    }
  });

  it('checks and dispatches the materialized method, URL, and query snapshot', async () => {
    const seen: Array<{
      method: string;
      url: string;
      corrNr: unknown;
    }> = [];
    const release = registerAdtBeforeRequestHook((options) => {
      seen.push({
        method: options.method,
        url: options.url,
        corrNr: options.query?.corrNr,
      });
    });
    const fetch = vi.fn<
      (input: string, init?: RequestInit) => Promise<Response>
    >(
      async () =>
        new Response('ok', { headers: { 'content-type': 'text/plain' } }),
    );
    vi.stubGlobal('fetch', fetch);

    try {
      const adapter = createAdtAdapter({
        baseUrl: 'https://sap.example.test',
        username: 'test',
        password: 'test',
      });
      const options = {
        method: 'GET',
        url: '/sap/bc/adt/original',
        query: { corrNr: 'DEVK900001' },
      };
      const pending = adapter.request(options);
      options.method = 'DELETE';
      options.url = '/sap/bc/adt/changed';
      options.query.corrNr = 'DEVK900002';
      await pending;

      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({
        method: 'GET',
        corrNr: 'DEVK900001',
      });
      expect(seen[0]?.url).toContain('/sap/bc/adt/original');
      expect(seen[0]?.url).toContain('corrNr=DEVK900001');

      const firstCall = fetch.mock.calls[0];
      expect(firstCall).toBeDefined();
      const [requestUrl, init] = firstCall!;
      expect(requestUrl).toContain('/sap/bc/adt/original');
      expect(requestUrl).toContain('corrNr=DEVK900001');
      expect(requestUrl).not.toContain('DEVK900002');
      expect(init?.method).toBe('GET');
    } finally {
      release();
    }
  });
});
