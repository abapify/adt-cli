import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdtAdapter } from '../src/adapter';
import { createAdtClient } from '../src/client';
import { runWithAdtAbortSignal } from '../src/cancellation';
import { registerAdtBeforeRequestHook } from '../src/before-request';
import type { Logger } from '../src/types';

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function textResponse(
  text: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(text, {
    status,
    headers: { 'content-type': 'text/plain', ...headers },
  });
}

function silentSleep() {
  return vi.fn(async (_ms: number, _signal?: AbortSignal) => undefined);
}

function clientWithSleep(
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
) {
  return createAdtClient({
    baseUrl: 'https://sap.example.test',
    username: 'test',
    password: 'test',
    transientReadRetry: { sleep },
  });
}

function loggerSpy(): {
  logger: Logger;
  debug: ReturnType<typeof vi.fn>;
} {
  const debug = vi.fn();
  const logger = {
    trace: vi.fn(),
    debug,
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    child: vi.fn(),
  };
  return { logger: logger as unknown as Logger, debug };
}

describe('automatic transient typed-read retry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('retries a typed contract GET once after 503 and honors Retry-After', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse('temporarily unavailable', 503, { 'retry-after': '2' }),
      )
      .mockResolvedValueOnce(jsonResponse({ systemID: 'T01' }));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      clientWithSleep(sleep).adt.core.http.systeminformation.getSystemInfo(),
    ).resolves.toMatchObject({ systemID: 'T01' });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(2000, undefined);
  });

  it('keeps secrets, credential-bearing URLs, and intermediate bodies out of retry diagnostics', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse('secret-intermediate-body', 429, {
          'retry-after': '0',
          'set-cookie': 'sap-sessionid=SESSIONSECRET; Path=/',
          'x-csrf-token': 'CSRFSECRET',
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ systemID: 'T01' }));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();
    const { logger, debug } = loggerSpy();
    const client = createAdtClient({
      baseUrl: 'https://urluser:urlsecret@sap.example.test',
      username: 'test',
      password: 'test',
      logger,
      transientReadRetry: { sleep },
    });

    await expect(
      client.adt.core.http.systeminformation.getSystemInfo(),
    ).resolves.toMatchObject({ systemID: 'T01' });

    const serializedDebug = debug.mock.calls
      .map((args) => JSON.stringify(args))
      .join('\n');
    expect(serializedDebug).toContain('retryAfterSource');
    expect(serializedDebug).toContain('[redacted]');
    expect(serializedDebug).not.toContain('secret-intermediate-body');
    expect(serializedDebug).not.toContain('SESSIONSECRET');
    expect(serializedDebug).not.toContain('CSRFSECRET');
    expect(serializedDebug).not.toContain('urlsecret');
  });

  it('redacts credential-like query parameters in retry diagnostics', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse('slow down', 429, { 'retry-after': '0' }),
      )
      .mockResolvedValueOnce(textResponse('ok'));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();
    const { logger, debug } = loggerSpy();
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      logger,
      transientReadRetry: { sleep },
    });

    await expect(
      client.fetch('/sap/bc/adt/example?access_token=QUERYSECRET', {
        retryTransient: true,
      }),
    ).resolves.toBe('ok');

    const serializedDebug = debug.mock.calls
      .map((args) => JSON.stringify(args))
      .join('\n');
    expect(serializedDebug).toContain('access_token=%5Bredacted%5D');
    expect(serializedDebug).not.toContain('QUERYSECRET');
  });

  it('bounds terminal HTTP error body reads', async () => {
    const largeBody = 'x'.repeat(70 * 1024);
    const fetch = vi.fn().mockResolvedValue(
      textResponse(largeBody, 500, {
        'content-length': String(largeBody.length),
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });

    const error = await adapter
      .request({
        method: 'GET',
        url: '/sap/bc/adt/example',
        metadata: { retryTransient: true },
      })
      .then(
        () => undefined,
        (caught: unknown) => caught,
      );

    expect(error).toMatchObject({ rawBody: '' });
  });

  it('uses at most one automatic retry for a typed contract GET', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(textResponse('slow down', 429, { 'retry-after': '0' })),
      );
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      clientWithSleep(sleep).adt.core.http.systeminformation.getSystemInfo(),
    ).rejects.toMatchObject({ name: 'AdtError', status: 429 });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('does not reset the typed-read retry budget after SAML re-authentication', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse('slow down', 429, { 'retry-after': '0' }),
      )
      .mockResolvedValueOnce(
        textResponse(
          '<html><form><input name="SAMLRequest" /></form></html>',
          200,
          {
            'content-type': 'text/html',
          },
        ),
      )
      .mockResolvedValueOnce(
        textResponse('still slow', 429, { 'retry-after': '0' }),
      )
      .mockResolvedValueOnce(jsonResponse({ systemID: 'T01' }));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      transientReadRetry: { sleep },
      onSessionExpired: async () => 'SAPSESSIONID=fresh',
    });

    const outcome = await client.adt.core.http.systeminformation
      .getSystemInfo()
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(outcome).toBeInstanceOf(Error);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('does not automatically retry other transient statuses for typed reads', async () => {
    const fetch = vi.fn().mockResolvedValue(textResponse('bad gateway', 502));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      clientWithSleep(sleep).adt.core.http.systeminformation.getSystemInfo(),
    ).rejects.toMatchObject({ name: 'AdtError', status: 502 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not automatically retry transient network failures for typed reads', async () => {
    const failure = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('connection reset'), {
        code: 'ECONNRESET',
      }),
    });
    const fetch = vi.fn().mockRejectedValue(failure);
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      clientWithSleep(sleep).adt.core.http.systeminformation.getSystemInfo(),
    ).rejects.toBe(failure);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('aborts while waiting for the typed-read retry delay', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(textResponse('slow down', 429))
      .mockImplementation(
        () =>
          new Promise<Response>(() => {
            // Never settles: a retry after cancellation would hang the test.
          }),
      );
    vi.stubGlobal('fetch', fetch);
    let rejectSleep: ((error: Error) => void) | undefined;
    const sleep = vi.fn(
      (_ms: number, signal?: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          rejectSleep = reject;
          signal?.addEventListener(
            'abort',
            () => {
              const error = new Error('execution deadline exceeded');
              error.name = 'AbortError';
              reject(error);
            },
            { once: true },
          );
        }),
    );
    const controller = new AbortController();

    const promise = runWithAdtAbortSignal(controller.signal, () =>
      clientWithSleep(sleep).adt.core.http.systeminformation.getSystemInfo(),
    );
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledTimes(1));
    controller.abort(new Error('execution deadline exceeded'));
    rejectSleep?.(
      Object.assign(new Error('execution deadline exceeded'), {
        name: 'AbortError',
      }),
    );

    await expect(promise).rejects.toMatchObject({
      name: 'AbortError',
      message: 'execution deadline exceeded',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('preserves an endpoint retryTransient override at the typed composition boundary', async () => {
    const fetch = vi.fn().mockResolvedValue(textResponse('busy', 503));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();
    const seenMetadata: unknown[] = [];
    const releaseHook = registerAdtBeforeRequestHook((options) => {
      if (options.url.includes('/sap/bc/adt/core/http/sessions')) {
        seenMetadata.push(options.metadata);
      }
    });

    try {
      await expect(
        clientWithSleep(sleep).adt.core.http.sessions.getSession(),
      ).rejects.toMatchObject({ name: 'AdtError', status: 503 });
    } finally {
      releaseHook();
    }

    expect(seenMetadata[0]).toMatchObject({ retryTransient: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not retry a raw client.fetch GET unless explicitly opted in', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        textResponse('slow down', 429, { 'retry-after': '0' }),
      );
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();
    const client = clientWithSleep(sleep);

    await expect(client.fetch('/sap/bc/adt/example')).rejects.toMatchObject({
      name: 'AdtError',
      status: 429,
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries an explicitly opted-in raw idempotent GET at most once', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        textResponse('slow down', 429, { 'retry-after': '0' }),
      )
      .mockResolvedValueOnce(textResponse('raw result'));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      clientWithSleep(sleep).fetch('/sap/bc/adt/example', {
        method: 'GET',
        retryTransient: true,
      }),
    ).resolves.toBe('raw result');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });
});

describe('automatic transient retry safety exclusions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function adapterWithSleep(
    sleep: (ms: number, signal?: AbortSignal) => Promise<void>,
  ) {
    return createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      transientReadRetry: { sleep },
    });
  }

  it('does not retry action-style GET requests even with explicit metadata', async () => {
    const fetch = vi.fn().mockResolvedValue(textResponse('busy', 503));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapterWithSleep(sleep).request({
        method: 'GET',
        url: '/sap/bc/adt/oo/classes/zcl_example',
        query: { _action: 'LOCK' },
        metadata: { retryTransient: true },
      }),
    ).rejects.toMatchObject({ name: 'AdtError', status: 503 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not retry action parameters embedded directly in the request URL', async () => {
    const fetch = vi.fn().mockResolvedValue(textResponse('busy', 503));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapterWithSleep(sleep).request({
        method: 'GET',
        url: '/sap/bc/adt/oo/classes/zcl_example?_action=LOCK',
        metadata: { retryTransient: true },
      }),
    ).rejects.toMatchObject({ name: 'AdtError', status: 503 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not retry requests carrying CSRF or security-session headers', async () => {
    const fetch = vi.fn().mockResolvedValue(textResponse('busy', 503));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapterWithSleep(sleep).request({
        method: 'GET',
        url: '/sap/bc/adt/example',
        headers: { 'x-csrf-token': 'Fetch' },
        metadata: { retryTransient: true },
      }),
    ).rejects.toMatchObject({ name: 'AdtError', status: 503 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not retry ADT sessions endpoint reads even with explicit metadata', async () => {
    const fetch = vi.fn().mockResolvedValue(textResponse('busy', 503));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapterWithSleep(sleep).request({
        method: 'GET',
        url: '/sap/bc/adt/core/http/sessions',
        metadata: { retryTransient: true },
      }),
    ).rejects.toMatchObject({ name: 'AdtError', status: 503 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it.each([
    '/sap/bc/cts_abapvcs/repository/REPO/pullByCommit',
    '/sap/bc/cts_abapvcs/repository/REPO/push',
    '/sap/bc/cts_abapvcs/repository/REPO/%70ush',
    '/sap/bc/cts_abapvcs/repository/REPO/branches/main/switch?branch=feature',
  ])(
    'does not retry mutation-shaped gCTS GET %s even with explicit metadata',
    async (url) => {
      const fetch = vi.fn().mockResolvedValue(textResponse('busy', 503));
      vi.stubGlobal('fetch', fetch);
      const sleep = silentSleep();

      await expect(
        adapterWithSleep(sleep).request({
          method: 'GET',
          url,
          metadata: { retryTransient: true },
        }),
      ).rejects.toMatchObject({ name: 'AdtError', status: 503 });

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    },
  );

  it('retries an eligible HEAD read at most once', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(textResponse('busy', 503, { 'retry-after': '0' }))
      .mockResolvedValueOnce(textResponse(''));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapterWithSleep(sleep).request({
        method: 'HEAD',
        url: '/sap/bc/adt/example',
        metadata: { retryTransient: true },
      }),
    ).resolves.toBe('');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('does not confuse a gCTS repository id with a mutation action segment', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(textResponse('busy', 503, { 'retry-after': '0' }))
      .mockResolvedValueOnce(textResponse('repository details'));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapterWithSleep(sleep).request({
        method: 'GET',
        url: '/sap/bc/cts_abapvcs/repository/push',
        metadata: { retryTransient: true },
      }),
    ).resolves.toBe('repository details');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('marks gCTS push as retryTransient false at the typed composition boundary', async () => {
    const fetch = vi.fn().mockResolvedValue(textResponse('busy', 503));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();
    const seenMetadata: unknown[] = [];
    const releaseHook = registerAdtBeforeRequestHook((options) => {
      if (options.url.includes('/sap/bc/cts_abapvcs/repository/REPO/push')) {
        seenMetadata.push(options.metadata);
      }
    });

    try {
      await expect(
        clientWithSleep(sleep).adt.gcts.repository.push('REPO'),
      ).rejects.toMatchObject({ name: 'AdtError', status: 503 });
    } finally {
      releaseHook();
    }

    expect(seenMetadata[0]).toMatchObject({ retryTransient: false });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('never retries POST writes even when metadata is maliciously supplied', async () => {
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let postAttempts = 0;
    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions' &&
        headers['x-sap-security-session'] === 'create'
      ) {
        return Promise.resolve(
          textResponse(
            `<atom:entry xmlns:atom="http://www.w3.org/2005/Atom"><atom:link href="${sessionPath}" rel="http://www.sap.com/adt/categories/core/http/sessions/securitysession"/></atom:entry>`,
          ),
        );
      }
      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions'
      ) {
        return Promise.resolve(
          textResponse('', 200, { 'x-csrf-token': 'csrf-token' }),
        );
      }
      if (method === 'DELETE' && url.pathname === sessionPath) {
        return Promise.resolve(textResponse(''));
      }
      if (method === 'POST' && url.pathname === '/write') {
        postAttempts += 1;
        return Promise.resolve(textResponse('slow down', 429));
      }
      return Promise.reject(new Error(`unexpected ${method} ${url.pathname}`));
    });
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapterWithSleep(sleep).request({
        method: 'POST',
        url: '/write',
        body: '<write />',
        metadata: { retryTransient: true },
      }),
    ).rejects.toMatchObject({ name: 'AdtError', status: 429 });

    expect(postAttempts).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});
