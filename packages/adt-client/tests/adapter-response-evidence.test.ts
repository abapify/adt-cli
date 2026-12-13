import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdtAdapter } from '../src/adapter';
import { registerAdtBeforeRequestHook } from '../src/before-request';
import { runWithAdtResponseEvidenceCapture } from '../src/response-evidence';

function adapter() {
  return createAdtAdapter({
    baseUrl: 'https://sap.example.test',
    username: 'test',
    password: 'test',
    onSessionExpired: async () => 'sap-session=new-cookie',
    transientReadRetry: { sleep: async () => undefined },
  });
}

function textResponse(text: string, etag?: string): Response {
  const headers = new Headers({ 'content-type': 'text/plain' });
  if (etag !== undefined) headers.set('etag', etag);
  return new Response(text, { status: 200, headers });
}

describe('ADT response evidence capture', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('distinguishes a captured missing ETag from no capture', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(textResponse('ok')));
    const outcome = await runWithAdtResponseEvidenceCapture(() =>
      adapter().request<string>({ method: 'GET', url: '/sap/bc/adt/x' }),
    );
    expect(outcome.result).toBe('ok');
    expect(outcome.evidence).toEqual({ etag: null });
  });

  it('isolates concurrent capture scopes when responses complete out of order', async () => {
    const pending = new Map<string, (response: Response) => void>();
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      return new Promise<Response>((resolve) => pending.set(url, resolve));
    });
    vi.stubGlobal('fetch', fetch);
    const adt = adapter();

    const first = runWithAdtResponseEvidenceCapture(() =>
      adt.request<string>({ method: 'GET', url: '/first' }),
    );
    const second = runWithAdtResponseEvidenceCapture(() =>
      adt.request<string>({ method: 'GET', url: '/second' }),
    );
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    pending.get('https://sap.example.test/second')?.(
      textResponse('second', '"second-etag"'),
    );
    pending.get('https://sap.example.test/first')?.(
      textResponse('first', '"first-etag"'),
    );

    await expect(second).resolves.toMatchObject({
      result: 'second',
      evidence: { etag: '"second-etag"' },
    });
    await expect(first).resolves.toMatchObject({
      result: 'first',
      evidence: { etag: '"first-etag"' },
    });
  });

  it('captures the final successful response after the bounded transient retry', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('busy', {
          status: 503,
          headers: { 'retry-after': '0' },
        }),
      )
      .mockResolvedValueOnce(textResponse('final', '"final-etag"'));
    vi.stubGlobal('fetch', fetch);

    const outcome = await runWithAdtResponseEvidenceCapture(() =>
      adapter().request<string>({
        method: 'GET',
        url: '/sap/bc/adt/repository/informationsystem/search',
        metadata: { retryTransient: true },
      }),
    );

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(outcome).toMatchObject({
      result: 'final',
      evidence: { etag: '"final-etag"' },
    });
  });

  it('captures the final non-SAML response after re-authentication', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('<html><form>SAMLRequest</form></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      )
      .mockResolvedValueOnce(textResponse('final', '"final-saml-etag"'));
    vi.stubGlobal('fetch', fetch);

    const outcome = await runWithAdtResponseEvidenceCapture(() =>
      adapter().request<string>({ method: 'GET', url: '/sap/bc/adt/x' }),
    );

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(outcome).toMatchObject({
      result: 'final',
      evidence: { etag: '"final-saml-etag"' },
    });
  });

  it('does not let an auxiliary pre-dispatch hook request claim source evidence', async () => {
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/auxiliary')) {
        return Promise.resolve(textResponse('auxiliary', '"auxiliary-etag"'));
      }
      return Promise.resolve(textResponse('source', '"source-etag"'));
    });
    vi.stubGlobal('fetch', fetch);
    const adt = adapter();
    let auxiliaryStarted = false;
    const releaseHook = registerAdtBeforeRequestHook(async (options) => {
      if (!options.url.endsWith('/source') || auxiliaryStarted) return;
      auxiliaryStarted = true;
      await adt.request({ method: 'GET', url: '/auxiliary' });
    });

    try {
      const outcome = await runWithAdtResponseEvidenceCapture(() =>
        adt.request<string>({ method: 'GET', url: '/source' }),
      );

      expect(fetch).toHaveBeenCalledTimes(2);
      expect(outcome).toMatchObject({
        result: 'source',
        evidence: { etag: '"source-etag"' },
      });
    } finally {
      releaseHook();
    }
  });

  it('does not let an auxiliary plugin request replace source evidence', async () => {
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/auxiliary')) {
        return Promise.resolve(textResponse('auxiliary', '"auxiliary-etag"'));
      }
      return Promise.resolve(textResponse('source', '"source-etag"'));
    });
    vi.stubGlobal('fetch', fetch);
    const adt = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      plugins: [
        {
          name: 'auxiliary-read',
          process: async (context) => {
            if (!context.url.endsWith('/source')) return undefined;
            await adt.request({ method: 'GET', url: '/auxiliary' });
            return undefined;
          },
        },
      ],
    });

    const outcome = await runWithAdtResponseEvidenceCapture(() =>
      adt.request<string>({ method: 'GET', url: '/source' }),
    );

    expect(outcome).toMatchObject({
      result: 'source',
      evidence: { etag: '"source-etag"' },
    });
  });

  it('does not capture secrets or unrelated response headers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('ok', {
          status: 200,
          headers: {
            'content-type': 'text/plain',
            etag: '"minimum-evidence"',
            'set-cookie': 'sap-session=secret',
            authorization: 'Bearer secret',
          },
        }),
      ),
    );

    const outcome = await runWithAdtResponseEvidenceCapture(() =>
      adapter().request<string>({ method: 'GET', url: '/sap/bc/adt/x' }),
    );

    expect(outcome.evidence).toEqual({ etag: '"minimum-evidence"' });
    expect(JSON.stringify(outcome.evidence)).not.toContain('secret');
  });
});
