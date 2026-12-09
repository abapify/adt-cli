import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdtClient } from '../src/index';

describe('createAdtClient().readTextBounded retry forwarding', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function client() {
    return createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });
  }

  function okResponse(text = 'REPORT z_example.'): Response {
    return new Response(text, { headers: { 'content-type': 'text/plain' } });
  }

  function errorResponse(status: number, text: string): Response {
    return new Response(text, {
      status,
      headers: { 'content-type': 'text/plain' },
    });
  }

  it('forwards opt-in retry options so public callers can enable retries', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503, 'down'))
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);

    await expect(
      client().readTextBounded(
        '/sap/bc/adt/oo/classes/zcl_example/source',
        1024,
        { retry: { maxAttempts: 3, delayMs: 1 } },
      ),
    ).resolves.toBe('REPORT z_example.');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('stays single-attempt by default through the public client', async () => {
    const fetch = vi.fn().mockResolvedValue(errorResponse(503, 'down'));
    vi.stubGlobal('fetch', fetch);

    await expect(
      client().readTextBounded(
        '/sap/bc/adt/oo/classes/zcl_example/source',
        1024,
      ),
    ).rejects.toMatchObject({ name: 'AdtError', status: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
