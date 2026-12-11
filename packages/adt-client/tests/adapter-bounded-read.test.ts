import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdtResponseTooLargeError, createAdtAdapter } from '../src/adapter';
import { runWithAdtAbortSignal } from '../src/cancellation';

describe('AdtHttpAdapter.readTextBounded', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is available for bounded plain-text reads', () => {
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    expect('readTextBounded' in adapter).toBe(true);
  });

  it('exports the bounded adapter error and option types from the package API', async () => {
    const publicApi = await import('../src');

    expect('AdtResponseTooLargeError' in publicApi).toBe(true);
  });

  it('rejects a known oversized Content-Length before reading the body', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() {
        cancelled = true;
      },
    });
    const getReader = vi.spyOn(body, 'getReader');
    const fetch = vi.fn().mockResolvedValue(
      new Response(body, {
        headers: { 'content-length': '15', 'content-type': 'text/plain' },
      }),
    );
    vi.stubGlobal('fetch', fetch);

    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    await expect(
      adapter.readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        10,
      ),
    ).rejects.toBeInstanceOf(AdtResponseTooLargeError);

    expect(getReader).not.toHaveBeenCalled();
    expect(cancelled).toBe(true);
  });

  it('aborts a streamed response when a chunk crosses the byte limit', async () => {
    let cancelled = false;
    let requestSignal: AbortSignal | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('1234'));
        controller.enqueue(new TextEncoder().encode('5678'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetch = vi.fn().mockImplementation((_input, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return Promise.resolve(
        new Response(body, { headers: { 'content-type': 'text/plain' } }),
      );
    });
    vi.stubGlobal('fetch', fetch);

    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    await expect(
      adapter.readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        6,
      ),
    ).rejects.toMatchObject({
      code: 'ADT_RESPONSE_TOO_LARGE',
      maxBytes: 6,
      receivedBytes: 8,
    });

    expect(requestSignal?.aborted).toBe(true);
    expect(cancelled).toBe(true);
  });
});

describe('AdtHttpAdapter.readTextBounded transient retry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function adapter() {
    return createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });
  }

  function okResponse(text = 'REPORT z_example.'): Response {
    return new Response(text, { headers: { 'content-type': 'text/plain' } });
  }

  function errorResponse(
    status: number,
    text: string,
    headers?: Record<string, string>,
  ): Response {
    return new Response(text, {
      status,
      headers: { 'content-type': 'text/plain', ...headers },
    });
  }

  /** A response without an automatic content-length header. */
  function streamedResponse(status: number, text: string): Response {
    const bytes = new TextEncoder().encode(text);
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      { status, headers: { 'content-type': 'text/plain' } },
    );
  }

  function transientFetchError(code: string): TypeError {
    return Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('connection reset'), { code }),
    });
  }

  function silentSleep() {
    return vi.fn(async (_ms: number) => undefined);
  }

  it('retries a transient HTTP 503 once and returns the body', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503, 'temporarily unavailable'))
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = vi.fn(
      async (_ms: number, _signal?: AbortSignal) => undefined,
    );

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep.mock.calls).toEqual([[250, undefined]]);
  });

  it('retries a fetch failure carrying a transient cause code', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(transientFetchError('ECONNRESET'))
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('retries a transport error whose code sits directly on the error', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new TypeError('i/o timeout'), { code: 'ETIMEDOUT' }),
      )
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('honors a numeric 429 Retry-After up to the five second cap', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        errorResponse(429, 'slow down', { 'retry-after': '10' }),
      )
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(sleep).toHaveBeenCalledWith(5000, undefined);
  });

  it('honors a numeric 503 Retry-After up to the five second cap', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        errorResponse(503, 'temporarily unavailable', { 'retry-after': '2' }),
      )
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(sleep).toHaveBeenCalledWith(2000, undefined);
  });

  it('honors an HTTP-date 503 Retry-After without wall-clock sleeps', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        errorResponse(503, 'temporarily unavailable', {
          'retry-after': new Date(Date.now() + 60_000).toUTCString(),
        }),
      )
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(sleep).toHaveBeenCalledWith(5000, undefined);
  });

  it('backs off exponentially and gives up with the last status', async () => {
    const fetch = vi.fn(() => Promise.resolve(errorResponse(503, 'down')));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).rejects.toMatchObject({
      name: 'AdtError',
      status: 503,
      rawBody: 'down',
    });

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([250, 750]);
  });

  it('never retries a non-retryable HTTP status', async () => {
    const fetch = vi.fn().mockResolvedValue(errorResponse(404, 'not found'));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).rejects.toMatchObject({ name: 'AdtError', status: 404 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('never retries a non-transient transport code', async () => {
    const failure = Object.assign(new TypeError('dns failure'), {
      code: 'ENOTFOUND',
    });
    const fetch = vi.fn().mockRejectedValue(failure);
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).rejects.toBe(failure);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('never retries an oversized successful response', async () => {
    let cancelled = false;
    const oversized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('12345678'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503, 'down'))
      .mockResolvedValueOnce(
        new Response(oversized, {
          headers: { 'content-type': 'text/plain' },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        6,
      ),
    ).rejects.toMatchObject({ code: 'ADT_RESPONSE_TOO_LARGE' });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(cancelled).toBe(true);
  });

  it('surfaces a truncated HTTP error body as AdtError, not too-large', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(streamedResponse(400, 'e'.repeat(64)));
    vi.stubGlobal('fetch', fetch);

    await expect(
      adapter().readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        10,
      ),
    ).rejects.toMatchObject({
      name: 'AdtError',
      status: 400,
      rawBody: 'e'.repeat(10),
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('caps the error snippet at 64 KiB even with a large maxBytes', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(streamedResponse(400, 'x'.repeat(64 * 1024 + 100))),
    );
    vi.stubGlobal('fetch', fetch);

    await expect(
      adapter().readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        1024 * 1024,
      ),
    ).rejects.toMatchObject({
      name: 'AdtError',
      status: 400,
      rawBody: 'x'.repeat(64 * 1024),
    });
  });

  it('returns an empty snippet when a declared error body exceeds the cap', async () => {
    // A retryable status with an oversized error body must still retry:
    // cancelling the oversized body must not abort the attempt controller.
    const fetch = vi.fn(() =>
      Promise.resolve(
        new Response('y'.repeat(70_000), {
          status: 503,
          headers: { 'content-length': '70000', 'content-type': 'text/plain' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024 * 1024,
      ),
    ).rejects.toMatchObject({
      name: 'AdtError',
      status: 503,
      rawBody: '',
    });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('makes a single attempt when maxAttempts is one', async () => {
    const fetch = vi.fn().mockResolvedValue(errorResponse(503, 'down'));
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 1, sleep },
        },
        1024,
      ),
    ).rejects.toMatchObject({ name: 'AdtError', status: 503 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('makes exactly one attempt by default: transient failures fail immediately', async () => {
    // Retries are opt-in: with no retry options at all, a retryable HTTP
    // status and a transient socket error each fail after a single attempt
    // with no backoff sleep scheduled.
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');

    const statusFetch = vi.fn().mockResolvedValue(errorResponse(503, 'down'));
    vi.stubGlobal('fetch', statusFetch);
    await expect(
      adapter().readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        1024,
      ),
    ).rejects.toMatchObject({ name: 'AdtError', status: 503 });
    expect(statusFetch).toHaveBeenCalledTimes(1);

    const networkFailure = transientFetchError('ECONNRESET');
    const networkFetch = vi.fn().mockRejectedValue(networkFailure);
    vi.stubGlobal('fetch', networkFetch);
    await expect(
      adapter().readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        1024,
      ),
    ).rejects.toBe(networkFailure);
    expect(networkFetch).toHaveBeenCalledTimes(1);

    expect(setTimeoutSpy).not.toHaveBeenCalled();
    setTimeoutSpy.mockRestore();
  });

  it('rejects invalid retry tunables before any request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 0 },
        },
        1024,
      ),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          // An integer above the safe range can never be reached by the
          // attempt counter, so the exhaustion check would never fire.
          retry: { maxAttempts: 2 ** 53 + 2 },
        },
        1024,
      ),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { delayMs: -1 },
        },
        1024,
      ),
    ).rejects.toBeInstanceOf(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps a terminal HTTP status terminal when its error body read fails', async () => {
    // A 404 whose body stream dies with a transient-looking socket error
    // must surface the 404: the body is diagnostics, never a retry signal.
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(
                  Object.assign(new Error('fetch failed'), {
                    code: 'ECONNRESET',
                  }),
                );
              },
            }),
            { status: 404, headers: { 'content-type': 'text/plain' } },
          ),
      )
      .mockResolvedValueOnce(okResponse('source after retry'));
    vi.stubGlobal('fetch', fetch);

    await expect(
      adapter().readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        1024,
      ),
    ).rejects.toMatchObject({ name: 'AdtError', status: 404 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('aborts the default backoff sleep when the execution signal aborts', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503, 'down'))
      .mockImplementation(
        () =>
          new Promise<Response>(() => {
            // Never settles: a second attempt would hang instead of racing.
          }),
      );
    vi.stubGlobal('fetch', fetch);
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const controller = new AbortController();

    const promise = runWithAdtAbortSignal(controller.signal, () =>
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3 },
        },
        1024,
      ),
    );
    await vi.waitFor(() => {
      expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 250);
    });
    controller.abort(new Error('execution deadline exceeded'));

    await expect(promise).rejects.toThrow('execution deadline exceeded');
    expect(fetch).toHaveBeenCalledTimes(1);
    setTimeoutSpy.mockRestore();
  });

  it('surfaces an abort inside the active execution as AbortError without any request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();

    // Defer the read one microtask so the abort lands while the execution
    // context is active but before the adapter's first fetch short-circuit.
    const promise = runWithAdtAbortSignal(controller.signal, () =>
      Promise.resolve().then(() =>
        adapter().readTextBounded(
          { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
          1024,
        ),
      ),
    );
    controller.abort(new Error('execution deadline exceeded'));

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    await expect(promise).rejects.toThrow('execution deadline exceeded');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('surfaces an abort landing before the HTTP error as AbortError, not AdtError', async () => {
    let releaseFirst: ((response: Response) => void) | undefined;
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            releaseFirst = resolve;
          }),
      )
      .mockImplementation(
        () =>
          new Promise<Response>(() => {
            // Never settles: a retry would hang instead of racing.
          }),
      );
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController();

    const promise = runWithAdtAbortSignal(controller.signal, () =>
      adapter().readTextBounded(
        { url: '/sap/bc/adt/oo/classes/zcl_example/source' },
        1024,
      ),
    );
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    controller.abort(new Error('execution deadline exceeded'));
    releaseFirst?.(errorResponse(503, 'down'));

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    await expect(promise).rejects.toThrow('execution deadline exceeded');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rebuilds request headers per attempt so rotated cookies are retried', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        errorResponse(503, 'down', {
          'set-cookie': 'sap-sessionid=RETRYCOOKIE; Path=/',
        }),
      )
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3 },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(fetch).toHaveBeenCalledTimes(2);
    const firstHeaders = fetch.mock.calls[0]?.[1]?.headers as Record<
      string,
      string
    >;
    const secondHeaders = fetch.mock.calls[1]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(firstHeaders['Cookie']).toBeUndefined();
    expect(secondHeaders['Cookie']).toContain('sap-sessionid=RETRYCOOKIE');
  });

  it('falls back to backoff when a 429 Retry-After is whitespace-only', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        errorResponse(429, 'slow down', { 'retry-after': '   ' }),
      )
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(sleep).toHaveBeenCalledWith(250, undefined);
  });

  it('retries when an empty-string code does not shadow the transient cause code', async () => {
    const failure = Object.assign(new TypeError('fetch failed'), {
      code: '',
      cause: Object.assign(new Error('connection reset'), {
        code: 'ECONNRESET',
      }),
    });
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(okResponse());
    vi.stubGlobal('fetch', fetch);
    const sleep = silentSleep();

    await expect(
      adapter().readTextBounded(
        {
          url: '/sap/bc/adt/oo/classes/zcl_example/source',
          retry: { maxAttempts: 3, sleep },
        },
        1024,
      ),
    ).resolves.toBe('REPORT z_example.');

    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
