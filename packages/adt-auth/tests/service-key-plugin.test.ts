/**
 * Unit tests for the service-key OAuth plugin callback server binding.
 *
 * The callback server must be reachable on the concrete loopback address the
 * client dials. Binding via `listen(port)` (IPv6 wildcard) breaks environments
 * whose kernel refuses IPv4-mapped connections to `::` — every login attempt
 * then fails with ECONNREFUSED 127.0.0.1:<port>. A wildcard bind is also a
 * security smell: the OAuth callback only ever needs to arrive on this host.
 */
import { createServer, type Server } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { describe, it, expect, afterEach, vi } from 'vitest';
import serviceKeyPlugin from '../src/plugins/service-key';
import type { BTPServiceKey } from '../src/types/service-key';

interface MockUaa {
  url: string;
  tokenRequests: string[];
  close: () => Promise<void>;
}

function serviceKey(uaaUrl: string, clientid: string): BTPServiceKey {
  return {
    uaa: {
      clientid,
      clientsecret: `${clientid}-secret`,
      url: uaaUrl,
    },
    url: 'https://abap.example.com',
    systemid: 'DEV',
  };
}

/** The mock only redirects to loopback callbacks — never an open redirect. */
function isLoopbackCallbackTarget(redirect: string): boolean {
  try {
    const { hostname } = new URL(redirect);
    return (
      hostname === '127.0.0.1' ||
      hostname === 'localhost' ||
      hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

async function startMockUaa(): Promise<MockUaa> {
  const tokenRequests: string[] = [];

  const server: Server = createServer((req, res) => {
    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (requestUrl.pathname === '/oauth/token' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const auth = req.headers.authorization ?? '';
        const encoded = auth.replace(/^Basic\s+/i, '');
        tokenRequests.push(
          Buffer.from(encoded, 'base64').toString('utf8').split(':')[0] ?? '',
        );
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: 'unit-test-token',
            token_type: 'bearer',
            expires_in: 3600,
          }),
        );
      });
      return;
    }

    if (requestUrl.pathname === '/oauth/authorize') {
      const redirect = requestUrl.searchParams.get('redirect_uri');
      const state = requestUrl.searchParams.get('state');
      // Only loopback callbacks are honored: the mock must never act as an
      // open redirect, so the destination host is validated and the target
      // rebuilt from a parsed URL.
      const target =
        redirect !== null && isLoopbackCallbackTarget(redirect)
          ? new URL(redirect)
          : undefined;
      if (!target) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('redirect_uri must be a loopback callback');
        return;
      }
      target.searchParams.set('code', 'mock-auth-code');
      target.searchParams.set('state', state ?? '');
      res.writeHead(302, { Location: target.toString() });
      res.end();
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await listenLoopbackWithRetry(server);
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('Mock UAA server did not expose a TCP port');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    tokenRequests,
    close: () =>
      new Promise<void>((resolveClose, rejectClose) => {
        server.closeAllConnections();
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      }),
  };
}

/** Grab a currently-free loopback port and release it again. */
async function getFreeLoopbackPort(): Promise<number> {
  const server = createTcpServer();
  await listenLoopbackWithRetry(server);
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  return port;
}

/**
 * Bind a test server to the IPv4 loopback on an OS-assigned port. WSL2's
 * relay layer occasionally refuses even a port-0 bind with a transient
 * EADDRINUSE under parallel test load; an unhandled bind error would crash
 * the worker, so retry instead.
 */
async function listenLoopbackWithRetry(
  server: Server,
  attempts = 5,
): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      await new Promise<void>((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(0, '127.0.0.1', () => resolveListen());
      });
      return;
    } catch (error) {
      const isAddrInUse =
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as NodeJS.ErrnoException).code === 'EADDRINUSE';
      if (!isAddrInUse || attempt === attempts - 1) {
        throw error;
      }
      await new Promise((resolveBackoff) =>
        setTimeout(resolveBackoff, 100 * (attempt + 1)),
      );
    }
  }
}

/**
 * An openBrowser stub that plays the browser. `completeCallback` derives the
 * URL the stub dials with the mock authorization code — loopback redirects
 * are completed by fetching the advertised redirect_uri, tunnel redirects by
 * fetching the local callback directly (as a tunnel daemon would forward).
 */
function createBrowserStub(completeCallback: (authUrl: URL) => URL): {
  openBrowser: (authUrl: string) => Promise<void>;
  capturedAuthUrl: () => URL;
} {
  let captured: URL | undefined;
  return {
    openBrowser: async (authUrl: string) => {
      captured = new URL(authUrl);
      const callback = completeCallback(captured);
      const response = await fetch(callback);
      await response.text();
      if (!response.ok) {
        throw new Error(`Callback responded HTTP ${response.status}`);
      }
    },
    capturedAuthUrl: () => {
      if (!captured) {
        throw new Error('openBrowser was never invoked');
      }
      return captured;
    },
  };
}

/** Loopback completion: fetch the redirect_uri the flow advertised. */
function fetchAdvertisedRedirect(authUrl: URL): URL {
  const callback = new URL(authUrl.searchParams.get('redirect_uri') ?? '');
  callback.searchParams.set('code', 'mock-auth-code');
  callback.searchParams.set('state', authUrl.searchParams.get('state') ?? '');
  return callback;
}

/** Tunnel completion: a tunnel forwards the callback to the local loopback. */
function fetchLoopbackCallback(port: number) {
  return (authUrl: URL): URL => {
    const callback = new URL(`http://127.0.0.1:${port}/callback`);
    callback.searchParams.set('code', 'mock-auth-code');
    callback.searchParams.set('state', authUrl.searchParams.get('state') ?? '');
    return callback;
  };
}

describe('service-key OAuth callback binding', () => {
  let uaa: MockUaa | undefined;

  afterEach(async () => {
    const current = uaa;
    uaa = undefined;
    if (current) {
      await current.close();
    }
  });

  it(
    'keeps the XSUAA-allowlisted localhost redirect and binds the IPv4 loopback',
    { retry: 2, timeout: 15_000 },
    async () => {
      const mock = await startMockUaa();
      uaa = mock;
      const port = await getFreeLoopbackPort();
      const browser = createBrowserStub(fetchAdvertisedRedirect);

      const result = await serviceKeyPlugin.authenticate({
        url: 'https://abap.example.com',
        serviceKey: serviceKey(mock.url, 'unit-client'),
        openBrowser: browser.openBrowser,
        callbackPort: port,
        timeoutMs: 15_000,
        log: vi.fn(),
      });

      expect(browser.capturedAuthUrl().searchParams.get('redirect_uri')).toBe(
        `http://localhost:${port}/callback`,
      );
      expect(result.method).toBe('cookie');
      expect(result.credentials.cookies).toBe(
        'Authorization: Bearer unit-test-token',
      );
      expect(mock.tokenRequests).toEqual(['unit-client']);
    },
  );

  it(
    'binds on the IPv4 loopback for an explicit localhost redirect URI',
    { retry: 2, timeout: 15_000 },
    async () => {
      const mock = await startMockUaa();
      uaa = mock;
      const port = await getFreeLoopbackPort();
      const redirectUri = `http://localhost:${port}/callback`;
      const browser = createBrowserStub(fetchAdvertisedRedirect);

      const result = await serviceKeyPlugin.authenticate({
        url: 'https://abap.example.com',
        serviceKey: serviceKey(mock.url, 'unit-client'),
        openBrowser: browser.openBrowser,
        callbackPort: port,
        redirectUri,
        timeoutMs: 15_000,
        log: vi.fn(),
      });

      expect(browser.capturedAuthUrl().searchParams.get('redirect_uri')).toBe(
        redirectUri,
      );
      expect(result.method).toBe('cookie');
      expect(mock.tokenRequests).toEqual(['unit-client']);
    },
  );

  const canBindIpv6Loopback = async (): Promise<boolean> =>
    new Promise((resolve) => {
      const probe = createTcpServer();
      probe.once('error', () => probe.close(() => resolve(false)));
      probe.listen(0, '::1', () => probe.close(() => resolve(true)));
    });

  it(
    'binds an IPv6 loopback redirect URI to ::1',
    { retry: 2, timeout: 15_000 },
    async (ctx) => {
      if (!(await canBindIpv6Loopback())) {
        return ctx.skip('IPv6 loopback is not available in this environment');
      }
      const mock = await startMockUaa();
      uaa = mock;
      const port = await getFreeLoopbackPort();
      const redirectUri = `http://[::1]:${port}/callback`;
      const browser = createBrowserStub(fetchAdvertisedRedirect);

      const result = await serviceKeyPlugin.authenticate({
        url: 'https://abap.example.com',
        serviceKey: serviceKey(mock.url, 'unit-client'),
        openBrowser: browser.openBrowser,
        callbackPort: port,
        redirectUri,
        timeoutMs: 15_000,
        log: vi.fn(),
      });

      expect(browser.capturedAuthUrl().searchParams.get('redirect_uri')).toBe(
        redirectUri,
      );
      expect(result.method).toBe('cookie');
      expect(mock.tokenRequests).toEqual(['unit-client']);
    },
  );

  it(
    'binds a non-loopback tunnel redirect on the local IPv4 loopback, never a wildcard',
    { retry: 2, timeout: 15_000 },
    async () => {
      const mock = await startMockUaa();
      uaa = mock;
      const port = await getFreeLoopbackPort();
      const browser = createBrowserStub(fetchLoopbackCallback(port));

      const result = await serviceKeyPlugin.authenticate({
        url: 'https://abap.example.com',
        serviceKey: serviceKey(mock.url, 'unit-client'),
        openBrowser: browser.openBrowser,
        callbackPort: port,
        redirectUri: 'https://tunnel.example.com/callback',
        timeoutMs: 15_000,
        log: vi.fn(),
      });

      expect(browser.capturedAuthUrl().searchParams.get('redirect_uri')).toBe(
        'https://tunnel.example.com/callback',
      );
      expect(result.method).toBe('cookie');
      expect(mock.tokenRequests).toEqual(['unit-client']);
    },
  );
});
