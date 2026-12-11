import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdtAdapter, type AdtAdapterConfig } from '../src/adapter';
import { runWithAdtAbortSignal } from '../src/cancellation';
import { SapRequestSemaphore } from '../src/utils/semaphore';

type DeferredResolve<T> = undefined extends T
  ? (value?: T | PromiseLike<T>) => void
  : (value: T | PromiseLike<T>) => void;

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: DeferredResolve<T>;
  reject: (error: unknown) => void;
} {
  let resolve!: DeferredResolve<T>;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res as DeferredResolve<T>;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(times = 4): Promise<void> {
  for (let index = 0; index < times; index++) await Promise.resolve();
}

function textResponse(
  text: string,
  headers?: Record<string, string>,
): Response {
  return new Response(text, {
    headers: { 'content-type': 'text/plain', ...headers },
  });
}

function responsePendingUntilAbort(
  signal?: AbortSignal | null,
): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    if (!signal) {
      reject(new Error('pending response missing abort signal'));
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    });
  });
}

function securitySessionCreateResponse(sessionPath: string): Response {
  return textResponse(
    `<atom:entry xmlns:atom="http://www.w3.org/2005/Atom"><atom:link href="${sessionPath}" rel="http://www.sap.com/adt/categories/core/http/sessions/securitysession"/></atom:entry>`,
  );
}

interface FakeFetchRequest {
  url: URL;
  method: string;
  securityMode: string | undefined;
}

const SESSIONS_PATH = '/sap/bc/adt/core/http/sessions';

function fakeFetchRequest(
  input: unknown,
  init?: RequestInit,
): FakeFetchRequest {
  const headers = init?.headers as Record<string, string> | undefined;
  return {
    url: new URL(String(input)),
    method: init?.method ?? 'GET',
    securityMode: headers?.['x-sap-security-session'],
  };
}

function isSessionsGet(request: FakeFetchRequest): boolean {
  return request.method === 'GET' && request.url.pathname === SESSIONS_PATH;
}

function isSecuritySessionCreate(request: FakeFetchRequest): boolean {
  return isSessionsGet(request) && request.securityMode === 'create';
}

function isMethodPath(
  request: FakeFetchRequest,
  method: string,
  path: string,
): boolean {
  return request.method === method && request.url.pathname === path;
}

type FakeFetchHandler = (
  request: FakeFetchRequest,
  init?: RequestInit,
) => Promise<Response>;

interface SecuritySessionFakeHandlers {
  sessionPath: string;
  create: FakeFetchHandler;
  csrf: FakeFetchHandler;
  deleteSession: FakeFetchHandler;
}

function securitySessionFakeResponse(
  request: FakeFetchRequest,
  handlers: SecuritySessionFakeHandlers,
  init?: RequestInit,
): Promise<Response> | undefined {
  if (isSecuritySessionCreate(request)) return handlers.create(request, init);
  if (isSessionsGet(request)) return handlers.csrf(request, init);
  if (isMethodPath(request, 'DELETE', handlers.sessionPath)) {
    return handlers.deleteSession(request, init);
  }
  return undefined;
}

function writeFakeResponse(
  request: FakeFetchRequest,
  writes: Record<string, FakeFetchHandler>,
  init?: RequestInit,
): Promise<Response> | undefined {
  if (request.method !== 'POST') return undefined;
  const write = new Map(Object.entries(writes)).get(request.url.pathname);
  return write?.(request, init);
}

function routeFakeRequest(
  request: FakeFetchRequest,
  sessionHandlers: SecuritySessionFakeHandlers,
  writes: Record<string, FakeFetchHandler>,
  init?: RequestInit,
): Promise<Response> {
  const response =
    securitySessionFakeResponse(request, sessionHandlers, init) ??
    writeFakeResponse(request, writes, init);
  if (response) return response;
  return Promise.reject(
    new Error(`unexpected ${request.method} ${request.url.pathname}`),
  );
}

function adapterFor(
  semaphore: SapRequestSemaphore,
  overrides: Partial<AdtAdapterConfig> = {},
) {
  return createAdtAdapter({
    baseUrl: 'https://sap.example.test',
    username: 'test',
    password: 'test',
    sapRequestSemaphore: semaphore,
    ...overrides,
  });
}

describe('ADT adapter SAP request semaphore integration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('introduces no queueing when no semaphore is configured', async () => {
    const firstResponse = deferred<Response>();
    const firstStarted = deferred();
    const secondStarted = deferred();
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/first')) {
        firstStarted.resolve();
        return firstResponse.promise;
      }
      if (url.includes('/second')) {
        secondStarted.resolve();
        return Promise.resolve(textResponse('second'));
      }
      return Promise.reject(new Error(`unexpected URL ${url}`));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });

    const first = adapter.request({ method: 'GET', url: '/first' });
    await firstStarted.promise;
    const second = adapter.request({ method: 'GET', url: '/second' });
    await secondStarted.promise;

    firstResponse.resolve(textResponse('first'));
    await expect(first).resolves.toBe('first');
    await expect(second).resolves.toBe('second');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('preserves CSRF-before-body-serialization ordering without a semaphore', async () => {
    const calls: string[] = [];
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let callCountAtBuild = -1;
    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const securityMode = (init?.headers as Record<string, string>)?.[
        'x-sap-security-session'
      ];
      calls.push(`${method} ${url.pathname}`);
      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions' &&
        securityMode === 'create'
      ) {
        return Promise.resolve(securitySessionCreateResponse(sessionPath));
      }
      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions'
      ) {
        return Promise.resolve(
          textResponse('', { 'x-csrf-token': 'csrf-token' }),
        );
      }
      if (method === 'DELETE' && url.pathname === sessionPath) {
        return Promise.resolve(textResponse(''));
      }
      if (method === 'POST' && url.pathname === '/write') {
        return Promise.resolve(textResponse('written'));
      }
      return Promise.reject(new Error(`unexpected ${method} ${url.pathname}`));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });

    await expect(
      adapter.request({
        method: 'POST',
        url: '/write',
        body: { valid: true },
        bodySchema: {
          build: () => {
            callCountAtBuild = calls.length;
            return '<write />';
          },
        },
      }),
    ).resolves.toBe('written');

    expect(callCountAtBuild).toBe(3);
    expect(calls).toEqual([
      'GET /sap/bc/adt/core/http/sessions',
      'GET /sap/bc/adt/core/http/sessions',
      `DELETE ${sessionPath}`,
      'POST /write',
    ]);
  });

  it('serializes concurrent first writes behind one security-session create', async () => {
    const semaphore = new SapRequestSemaphore(2);
    const createStarted = deferred();
    const createResponse = deferred<Response>();
    const firstWriteStarted = deferred();
    const secondWriteStarted = deferred();
    const firstWriteResponse = deferred<Response>();
    const secondWriteResponse = deferred<Response>();
    const events: string[] = [];
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let createCount = 0;

    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) =>
      routeFakeRequest(
        fakeFetchRequest(input, init),
        {
          sessionPath,
          create: () => {
            createCount += 1;
            events.push('security-session create');
            createStarted.resolve();
            return createResponse.promise;
          },
          csrf: () => {
            events.push('csrf fetch');
            return Promise.resolve(
              textResponse('', { 'x-csrf-token': 'csrf-token' }),
            );
          },
          deleteSession: () => {
            events.push('security-session delete');
            return Promise.resolve(textResponse(''));
          },
        },
        {
          '/write-one': () => {
            events.push('write one');
            firstWriteStarted.resolve();
            return firstWriteResponse.promise;
          },
          '/write-two': () => {
            events.push('write two');
            secondWriteStarted.resolve();
            return secondWriteResponse.promise;
          },
        },
        init,
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);

    const first = adapter.request({
      method: 'POST',
      url: '/write-one',
      body: '<one />',
    });
    const second = adapter.request({
      method: 'POST',
      url: '/write-two',
      body: '<two />',
    });

    await createStarted.promise;
    await flushMicrotasks(8);
    expect(createCount).toBe(1);

    createResponse.resolve(securitySessionCreateResponse(sessionPath));
    await firstWriteStarted.promise;
    await secondWriteStarted.promise;
    expect(createCount).toBe(1);

    firstWriteResponse.resolve(textResponse('one written'));
    secondWriteResponse.resolve(textResponse('two written'));
    await expect(first).resolves.toBe('one written');
    await expect(second).resolves.toBe('two written');

    const deleteIndex = events.indexOf('security-session delete');
    expect(
      events.filter((event) => event === 'security-session create'),
    ).toHaveLength(1);
    expect(events.indexOf('write one')).toBeGreaterThan(deleteIndex);
    expect(events.indexOf('write two')).toBeGreaterThan(deleteIndex);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('aborts a caller queued behind initialization before it handshakes or writes', async () => {
    const createStarted = deferred();
    const createResponse = deferred<Response>();
    const events: string[] = [];
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let createCount = 0;

    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) =>
      routeFakeRequest(
        fakeFetchRequest(input, init),
        {
          sessionPath,
          create: () => {
            createCount += 1;
            events.push('security-session create');
            createStarted.resolve();
            return createResponse.promise;
          },
          csrf: () => {
            events.push('csrf fetch');
            return Promise.resolve(
              textResponse('', { 'x-csrf-token': 'csrf-token' }),
            );
          },
          deleteSession: () => {
            events.push('security-session delete');
            return Promise.resolve(textResponse(''));
          },
        },
        {
          '/write-one': () => {
            events.push('write one');
            return Promise.resolve(textResponse('one written'));
          },
          '/write-two': () => {
            events.push('write two');
            return Promise.resolve(textResponse('two written'));
          },
        },
        init,
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });
    const abortController = new AbortController();

    const first = adapter.request({
      method: 'POST',
      url: '/write-one',
      body: '<one />',
    });
    await createStarted.promise;
    const second = runWithAdtAbortSignal(abortController.signal, () =>
      adapter.request({
        method: 'POST',
        url: '/write-two',
        body: '<two />',
      }),
    );
    await flushMicrotasks(8);

    abortController.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    expect(events).not.toContain('write two');

    createResponse.resolve(securitySessionCreateResponse(sessionPath));
    await expect(first).resolves.toBe('one written');
    expect(createCount).toBe(1);
    expect(
      events.filter((event) => event === 'security-session create'),
    ).toHaveLength(1);
    expect(events).not.toContain('write two');
  });

  it('keeps a running handshake cancellation caller-scoped and cleans up before an independent waiter initializes', async () => {
    const semaphore = new SapRequestSemaphore(2);
    const firstCsrfStarted = deferred();
    const events: string[] = [];
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let createCount = 0;
    let csrfFetchCount = 0;
    let cleanupCsrfSignal: AbortSignal | null | undefined;
    let cleanupDeleteSignal: AbortSignal | null | undefined;

    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) =>
      routeFakeRequest(
        fakeFetchRequest(input, init),
        {
          sessionPath,
          create: () => {
            createCount += 1;
            events.push(`security-session create ${createCount}`);
            return Promise.resolve(securitySessionCreateResponse(sessionPath));
          },
          csrf: (_request, init) => {
            csrfFetchCount += 1;
            events.push(`csrf fetch ${csrfFetchCount}`);
            if (csrfFetchCount === 2) {
              cleanupCsrfSignal = init?.signal ?? null;
            }
            if (csrfFetchCount === 1) {
              firstCsrfStarted.resolve();
              return responsePendingUntilAbort(init?.signal);
            }
            return Promise.resolve(
              textResponse('', {
                'x-csrf-token':
                  csrfFetchCount === 2 ? 'cleanup-csrf-token' : 'csrf-token',
              }),
            );
          },
          deleteSession: (_request, init) => {
            events.push('security-session delete');
            if (cleanupDeleteSignal === undefined) {
              cleanupDeleteSignal = init?.signal ?? null;
            }
            return Promise.resolve(textResponse(''));
          },
        },
        {
          '/write-one': () => {
            events.push('write one');
            return Promise.resolve(textResponse('one written'));
          },
          '/write-two': () => {
            events.push('write two');
            return Promise.resolve(textResponse('two written'));
          },
        },
        init,
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);
    const firstAbort = new AbortController();

    const first = runWithAdtAbortSignal(firstAbort.signal, () =>
      adapter.request({
        method: 'POST',
        url: '/write-one',
        body: '<one />',
      }),
    );
    await firstCsrfStarted.promise;
    const second = adapter.request({
      method: 'POST',
      url: '/write-two',
      body: '<two />',
    });
    await flushMicrotasks(8);

    firstAbort.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toBe('two written');

    expect(createCount).toBe(2);
    expect(cleanupCsrfSignal).toBeTruthy();
    expect(cleanupDeleteSignal).toBeTruthy();
    expect(cleanupCsrfSignal).not.toBe(firstAbort.signal);
    expect(cleanupDeleteSignal).not.toBe(firstAbort.signal);
    expect(cleanupDeleteSignal).toBe(cleanupCsrfSignal);
    expect(cleanupCsrfSignal?.aborted).toBe(false);
    expect(cleanupDeleteSignal?.aborted).toBe(false);
    expect(events).not.toContain('write one');
    expect(events.indexOf('security-session create 2')).toBeGreaterThan(
      events.indexOf('security-session delete'),
    );
    expect(events.indexOf('write two')).toBeGreaterThan(
      events.indexOf('security-session create 2'),
    );
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('keeps direct failed-handshake cleanup inside the initialization mutex', async () => {
    const firstCsrfStarted = deferred();
    const cleanupCsrfStarted = deferred();
    const cleanupCsrfResponse = deferred<Response>();
    const events: string[] = [];
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let createCount = 0;
    let csrfFetchCount = 0;

    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) =>
      routeFakeRequest(
        fakeFetchRequest(input, init),
        {
          sessionPath,
          create: () => {
            createCount += 1;
            events.push(`security-session create ${createCount}`);
            return Promise.resolve(securitySessionCreateResponse(sessionPath));
          },
          csrf: (_request, csrfInit) => {
            csrfFetchCount += 1;
            events.push(`csrf fetch ${csrfFetchCount}`);
            if (csrfFetchCount === 1) {
              firstCsrfStarted.resolve();
              return responsePendingUntilAbort(csrfInit?.signal);
            }
            if (csrfFetchCount === 2) {
              cleanupCsrfStarted.resolve();
              return cleanupCsrfResponse.promise;
            }
            return Promise.resolve(
              textResponse('', { 'x-csrf-token': 'csrf-token' }),
            );
          },
          deleteSession: () => {
            events.push('security-session delete');
            return Promise.resolve(textResponse(''));
          },
        },
        {
          '/write-one': () => {
            events.push('write one');
            return Promise.resolve(textResponse('one written'));
          },
          '/write-two': () => {
            events.push('write two');
            return Promise.resolve(textResponse('two written'));
          },
        },
        init,
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });
    const firstAbort = new AbortController();

    const first = runWithAdtAbortSignal(firstAbort.signal, () =>
      adapter.request({
        method: 'POST',
        url: '/write-one',
        body: '<one />',
      }),
    );
    await firstCsrfStarted.promise;
    const second = adapter.request({
      method: 'POST',
      url: '/write-two',
      body: '<two />',
    });
    await flushMicrotasks(4);
    firstAbort.abort();
    await cleanupCsrfStarted.promise;
    await flushMicrotasks(8);
    expect(createCount).toBe(1);

    cleanupCsrfResponse.resolve(
      textResponse('', { 'x-csrf-token': 'cleanup-csrf-token' }),
    );
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toBe('two written');

    expect(createCount).toBe(2);
    expect(events).not.toContain('write one');
    expect(events.indexOf('security-session create 2')).toBeGreaterThan(
      events.indexOf('security-session delete'),
    );
  });

  it('bounds direct failed-handshake cleanup independently of the caller', async () => {
    vi.useFakeTimers();
    try {
      const firstCsrfStarted = deferred();
      const cleanupCsrfStarted = deferred();
      const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
      let createCount = 0;
      let csrfFetchCount = 0;
      let cleanupSignal: AbortSignal | null | undefined;

      const fetch = vi.fn().mockImplementation((input, init?: RequestInit) =>
        routeFakeRequest(
          fakeFetchRequest(input, init),
          {
            sessionPath,
            create: () => {
              createCount += 1;
              return Promise.resolve(
                securitySessionCreateResponse(sessionPath),
              );
            },
            csrf: (_request, csrfInit) => {
              csrfFetchCount += 1;
              if (csrfFetchCount === 1) {
                firstCsrfStarted.resolve();
                return responsePendingUntilAbort(csrfInit?.signal);
              }
              if (csrfFetchCount === 2) {
                cleanupSignal = csrfInit?.signal ?? null;
                cleanupCsrfStarted.resolve();
                return responsePendingUntilAbort(csrfInit?.signal);
              }
              return Promise.resolve(
                textResponse('', { 'x-csrf-token': 'csrf-token' }),
              );
            },
            deleteSession: () => Promise.resolve(textResponse('')),
          },
          {
            '/write-one': () => Promise.resolve(textResponse('one written')),
            '/write-two': () => Promise.resolve(textResponse('two written')),
          },
          init,
        ),
      );
      vi.stubGlobal('fetch', fetch);
      const adapter = createAdtAdapter({
        baseUrl: 'https://sap.example.test',
        username: 'test',
        password: 'test',
      });
      const firstAbort = new AbortController();

      const first = runWithAdtAbortSignal(firstAbort.signal, () =>
        adapter.request({
          method: 'POST',
          url: '/write-one',
          body: '<one />',
        }),
      );
      const firstOutcome = first.catch((error: unknown) => error);
      await firstCsrfStarted.promise;
      const second = adapter.request({
        method: 'POST',
        url: '/write-two',
        body: '<two />',
      });
      await flushMicrotasks(4);
      firstAbort.abort();
      await cleanupCsrfStarted.promise;
      expect(cleanupSignal).toBeTruthy();
      expect(cleanupSignal).not.toBe(firstAbort.signal);
      expect(cleanupSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(4_999);
      expect(createCount).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await firstOutcome).toMatchObject({ name: 'AbortError' });
      await expect(second).resolves.toBe('two written');
      expect(cleanupSignal?.aborted).toBe(true);
      expect(createCount).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves boolean admission compatibility and retries initialization after failure', async () => {
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let createCount = 0;
    let firstWriteCount = 0;
    let secondWriteCount = 0;

    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) =>
      routeFakeRequest(
        fakeFetchRequest(input, init),
        {
          sessionPath,
          create: () => {
            createCount += 1;
            if (createCount === 1) {
              return Promise.resolve(
                new Response('create failed', {
                  status: 500,
                  headers: { 'content-type': 'text/plain' },
                }),
              );
            }
            return Promise.resolve(securitySessionCreateResponse(sessionPath));
          },
          csrf: () =>
            Promise.resolve(textResponse('', { 'x-csrf-token': 'csrf-token' })),
          deleteSession: () => Promise.resolve(textResponse('')),
        },
        {
          '/write-first': () => {
            firstWriteCount += 1;
            return Promise.resolve(textResponse('first written'));
          },
          '/write-second': () => {
            secondWriteCount += 1;
            return Promise.resolve(textResponse('second written'));
          },
        },
        init,
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });

    await expect(
      adapter.request({
        method: 'POST',
        url: '/write-first',
        body: '<first />',
      }),
    ).resolves.toBe('first written');
    expect(createCount).toBe(1);
    expect(firstWriteCount).toBe(1);

    await expect(
      adapter.request({
        method: 'POST',
        url: '/write-second',
        body: '<second />',
      }),
    ).resolves.toBe('second written');
    expect(createCount).toBe(2);
    expect(secondWriteCount).toBe(1);
  });

  it('fails local body serialization before acquiring a semaphore slot', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const acquire = vi.spyOn(semaphore, 'acquire');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);

    await expect(
      adapter.request({
        method: 'POST',
        url: '/write',
        body: { invalid: true },
        bodySchema: {
          build: () => {
            throw new Error('invalid local body');
          },
        },
      }),
    ).rejects.toThrow('invalid local body');

    expect(acquire).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('serializes concurrent adapter.request and readTextBounded network work', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const firstResponse = deferred<Response>();
    const firstStarted = deferred();
    const secondStarted = deferred();
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/first')) {
        firstStarted.resolve();
        return firstResponse.promise;
      }
      if (url.includes('/second')) {
        secondStarted.resolve();
        return Promise.resolve(textResponse('second'));
      }
      return Promise.reject(new Error(`unexpected URL ${url}`));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);

    const first = adapter.request({ method: 'GET', url: '/first' });
    await firstStarted.promise;
    const second = adapter.readTextBounded({ url: '/second' }, 1024);
    await flushMicrotasks();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(semaphore.inflight).toBe(1);
    expect(semaphore.waiting).toBe(1);

    firstResponse.resolve(textResponse('first'));
    await expect(first).resolves.toBe('first');
    await secondStarted.promise;
    await expect(second).resolves.toBe('second');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(semaphore.inflight).toBe(0);
  });

  it('keeps bounded-read backoff and retry inside the same logical operation', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const backoff = deferred();
    const retryDispatched = deferred();
    const afterStarted = deferred();
    let flakyCalls = 0;
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/flaky')) {
        flakyCalls += 1;
        if (flakyCalls === 1) {
          return Promise.resolve(
            new Response('temporarily unavailable', {
              status: 503,
              headers: { 'content-type': 'text/plain' },
            }),
          );
        }
        retryDispatched.resolve();
        return Promise.resolve(textResponse('retried'));
      }
      if (url.includes('/after')) {
        afterStarted.resolve();
        return Promise.resolve(textResponse('after'));
      }
      return Promise.reject(new Error(`unexpected URL ${url}`));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);
    const sleep = vi.fn(async () => backoff.promise);

    const first = adapter.readTextBounded(
      {
        url: '/flaky',
        retry: { maxAttempts: 2, sleep },
      },
      1024,
    );
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledTimes(1));
    const after = adapter.request({ method: 'GET', url: '/after' });
    await flushMicrotasks();

    expect(semaphore.inflight).toBe(1);
    expect(semaphore.waiting).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(1);

    backoff.resolve();
    await retryDispatched.promise;
    await expect(first).resolves.toBe('retried');
    await afterStarted.promise;
    await expect(after).resolves.toBe('after');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('keeps typed-read retry delay and retry network attempt inside one logical operation', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const backoff = deferred();
    const retryDispatched = deferred();
    const afterStarted = deferred();
    let flakyCalls = 0;
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/flaky-typed')) {
        flakyCalls += 1;
        if (flakyCalls === 1) {
          return Promise.resolve(
            new Response('slow down', {
              status: 429,
              headers: { 'content-type': 'text/plain' },
            }),
          );
        }
        retryDispatched.resolve();
        return Promise.resolve(textResponse('typed retry succeeded'));
      }
      if (url.includes('/after')) {
        afterStarted.resolve();
        return Promise.resolve(textResponse('after'));
      }
      return Promise.reject(new Error(`unexpected URL ${url}`));
    });
    vi.stubGlobal('fetch', fetch);
    const sleep = vi.fn(async () => backoff.promise);
    const adapter = adapterFor(semaphore, {
      transientReadRetry: { sleep },
    });

    const first = adapter.request({
      method: 'GET',
      url: '/flaky-typed',
      metadata: { retryTransient: true },
    });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledTimes(1));
    const after = adapter.request({ method: 'GET', url: '/after' });
    await flushMicrotasks();

    expect(semaphore.inflight).toBe(1);
    expect(semaphore.waiting).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(1);

    backoff.resolve();
    await retryDispatched.promise;
    await expect(first).resolves.toBe('typed retry succeeded');
    await afterStarted.promise;
    await expect(after).resolves.toBe('after');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('keeps a write security-session handshake inside the same logical operation', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const writeResponse = deferred<Response>();
    const writeStarted = deferred();
    const afterStarted = deferred();
    const calls: string[] = [];
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url.pathname}`);

      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions' &&
        (init?.headers as Record<string, string>)?.[
          'x-sap-security-session'
        ] === 'create'
      ) {
        return Promise.resolve(securitySessionCreateResponse(sessionPath));
      }
      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions'
      ) {
        return Promise.resolve(
          textResponse('', { 'x-csrf-token': 'csrf-token' }),
        );
      }
      if (method === 'DELETE' && url.pathname === sessionPath) {
        return Promise.resolve(textResponse(''));
      }
      if (method === 'POST' && url.pathname === '/write') {
        writeStarted.resolve();
        return writeResponse.promise;
      }
      if (method === 'GET' && url.pathname === '/after') {
        afterStarted.resolve();
        return Promise.resolve(textResponse('after'));
      }
      return Promise.reject(new Error(`unexpected ${method} ${url.pathname}`));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);

    const write = adapter.request({
      method: 'POST',
      url: '/write',
      body: '<write />',
    });
    await writeStarted.promise;
    const after = adapter.request({ method: 'GET', url: '/after' });
    await flushMicrotasks();

    expect(calls).toEqual([
      'GET /sap/bc/adt/core/http/sessions',
      'GET /sap/bc/adt/core/http/sessions',
      `DELETE ${sessionPath}`,
      'POST /write',
    ]);
    expect(semaphore.waiting).toBe(1);

    writeResponse.resolve(textResponse('written'));
    await expect(write).resolves.toBe('written');
    await afterStarted.promise;
    await expect(after).resolves.toBe('after');
    expect(calls.at(-1)).toBe('GET /after');
  });

  it('keeps failed write-session cleanup inside the same logical operation', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const calls: string[] = [];
    const sessionPath = '/sap/bc/adt/core/http/sessions/SESSIONID';
    let csrfUseCount = 0;
    const fetch = vi.fn().mockImplementation((input, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const securityMode = (init?.headers as Record<string, string>)?.[
        'x-sap-security-session'
      ];
      calls.push(`${method} ${url.pathname}`);

      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions' &&
        securityMode === 'create'
      ) {
        return Promise.resolve(securitySessionCreateResponse(sessionPath));
      }
      if (
        method === 'GET' &&
        url.pathname === '/sap/bc/adt/core/http/sessions'
      ) {
        csrfUseCount += 1;
        return Promise.resolve(
          csrfUseCount === 1
            ? textResponse('')
            : textResponse('', { 'x-csrf-token': 'cleanup-csrf' }),
        );
      }
      if (method === 'DELETE' && url.pathname === sessionPath) {
        return Promise.resolve(textResponse(''));
      }
      if (method === 'POST' && url.pathname === '/write') {
        return Promise.resolve(textResponse('written'));
      }
      return Promise.reject(new Error(`unexpected ${method} ${url.pathname}`));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);

    await expect(
      adapter.request({ method: 'POST', url: '/write', body: '<write />' }),
    ).resolves.toBe('written');

    expect(calls).toEqual([
      'GET /sap/bc/adt/core/http/sessions',
      'GET /sap/bc/adt/core/http/sessions',
      'GET /sap/bc/adt/core/http/sessions',
      `DELETE ${sessionPath}`,
      'POST /write',
    ]);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('retries SAML re-authentication inside the held network slot without deadlock', async () => {
    const semaphore = new SapRequestSemaphore(1);
    let samlFetchCount = 0;
    const fetch = vi.fn().mockImplementation((input) => {
      if (!String(input).includes('/saml-protected')) {
        return Promise.reject(new Error('unexpected URL'));
      }
      samlFetchCount += 1;
      if (samlFetchCount === 1) {
        return Promise.resolve(
          new Response('<html><form>SAMLRequest</form></html>', {
            headers: { 'content-type': 'text/html' },
          }),
        );
      }
      return Promise.resolve(textResponse('reauthenticated'));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore, {
      cookieHeader: 'sap-session=expired',
      onSessionExpired: async () => 'sap-session=refreshed',
    });

    await expect(
      adapter.request({ method: 'GET', url: '/saml-protected' }),
    ).resolves.toBe('reauthenticated');

    expect(samlFetchCount).toBe(2);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('releases the network slot before adapter-reentrant plugin execution', async () => {
    const semaphore = new SapRequestSemaphore(1);
    let inflightDuringPlugin = -1;
    let nestedResult: unknown;
    const fetch = vi.fn().mockImplementation((input) => {
      const url = String(input);
      if (url.includes('/plugin')) {
        return Promise.resolve(textResponse('plugin response'));
      }
      if (url.includes('/nested')) {
        return Promise.resolve(textResponse('nested response'));
      }
      return Promise.reject(new Error(`unexpected URL ${url}`));
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore, {
      plugins: [
        {
          name: 'capture-slot-state',
          process: async (context) => {
            if (!context.url.includes('/plugin')) return undefined;
            inflightDuringPlugin = semaphore.inflight;
            nestedResult = await adapter.request({
              method: 'GET',
              url: '/nested',
            });
            return undefined;
          },
        },
      ],
    });

    await expect(
      adapter.request({ method: 'GET', url: '/plugin' }),
    ).resolves.toBe('plugin response');
    expect(inflightDuringPlugin).toBe(0);
    expect(nestedResult).toBe('nested response');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });

  it('aborts a queued operation before dispatching any network work for it', async () => {
    const semaphore = new SapRequestSemaphore(1);
    const firstResponse = deferred<Response>();
    const firstStarted = deferred();
    const fetch = vi.fn().mockImplementation((input) => {
      if (!String(input).includes('/first')) {
        return Promise.reject(new Error('queued operation reached network'));
      }
      firstStarted.resolve();
      return firstResponse.promise;
    });
    vi.stubGlobal('fetch', fetch);
    const adapter = adapterFor(semaphore);
    const abortController = new AbortController();

    const first = adapter.request({ method: 'GET', url: '/first' });
    await firstStarted.promise;
    const second = runWithAdtAbortSignal(abortController.signal, () =>
      adapter.request({ method: 'GET', url: '/second' }),
    );
    await flushMicrotasks();
    expect(semaphore.waiting).toBe(1);

    abortController.abort(new Error('execution deadline exceeded'));
    await expect(second).rejects.toMatchObject({
      name: 'AbortError',
      message: 'execution deadline exceeded',
    });
    expect(fetch).toHaveBeenCalledTimes(1);

    firstResponse.resolve(textResponse('first'));
    await expect(first).resolves.toBe('first');
    await flushMicrotasks();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(semaphore.inflight).toBe(0);
    expect(semaphore.waiting).toBe(0);
  });
});
