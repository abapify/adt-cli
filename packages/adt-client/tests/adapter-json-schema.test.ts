import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdtAdapter } from '../src/adapter';

describe('AdtHttpAdapter JSON response schemas', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses a serializable response schema parser for JSON content', async () => {
    const parse = vi.fn((raw: string) => ({ parsed: raw }));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('{"ok":true}', {
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    await expect(
      adapter.request({
        method: 'GET',
        url: '/sap/bc/adt/example',
        responses: { 200: { parse } },
      }),
    ).resolves.toEqual({ parsed: '{"ok":true}' });
    expect(parse).toHaveBeenCalledWith('{"ok":true}');
  });

  it('does not pass JSON content to a typed XML schema parser', async () => {
    const parse = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('{"ok":true}', {
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    await expect(
      adapter.request({
        method: 'GET',
        url: '/sap/bc/adt/example',
        responses: { 200: { schema: {}, parse } },
      }),
    ).resolves.toEqual({ ok: true });
    expect(parse).not.toHaveBeenCalled();
  });
});
