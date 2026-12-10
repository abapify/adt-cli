/**
 * Regression tests for MCP HTTP Layer-1 edge rate limiting. These tests use
 * only in-process loopback/mock composition; no live SAP or BTP system is
 * involved.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { performance } from 'node:perf_hooks';
import { describe, it, afterEach, vi } from 'vitest';
import {
  createHttpMcpHandler,
  DEFAULT_MCP_HTTP_RATE_LIMIT_PER_MINUTE,
  MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING,
  FixedWindowRateLimiter,
  normalizeClientIpKey,
  resolveMcpHttpRateLimitPerMinute,
  type HttpMcpHandler,
  type HttpServerOptions,
} from '../src/lib/http/server.js';
import {
  clientIpKeyFromRequest,
  resolveMcpHttpTrustProxy,
} from '../src/lib/http/rate-limit.js';
import { createSessionRegistry } from '../src/lib/session/registry.js';

const noopLog = () => undefined;

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
};

describe('MCP HTTP rate-limit configuration', () => {
  it('uses the 600/minute default and exact precedence chain', () => {
    assert.equal(
      resolveMcpHttpRateLimitPerMinute(),
      DEFAULT_MCP_HTTP_RATE_LIMIT_PER_MINUTE,
    );
    assert.equal(DEFAULT_MCP_HTTP_RATE_LIMIT_PER_MINUTE, 600);
    assert.equal(
      resolveMcpHttpRateLimitPerMinute({ envValue: '100' }),
      100,
      'environment is used when no higher-precedence value exists',
    );
    assert.equal(
      resolveMcpHttpRateLimitPerMinute({ cliValue: '200', envValue: '100' }),
      200,
      'CLI wins over environment',
    );
    assert.equal(
      resolveMcpHttpRateLimitPerMinute({
        serverOption: 300,
        cliValue: '200',
        envValue: '100',
      }),
      300,
      'explicit server option wins over CLI and environment',
    );
    assert.equal(
      resolveMcpHttpRateLimitPerMinute({
        serverOption: MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING,
      }),
      MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING,
    );
  });

  it('resolves 0 as an explicit valid disable value at every precedence level', () => {
    assert.equal(resolveMcpHttpRateLimitPerMinute({ serverOption: 0 }), 0);
    assert.equal(resolveMcpHttpRateLimitPerMinute({ cliValue: '0' }), 0);
    assert.equal(resolveMcpHttpRateLimitPerMinute({ envValue: '0' }), 0);
  });

  it('fails closed for empty, malformed, negative, non-finite, and over-ceiling values', () => {
    const invalidStrings = ['', 'abc', '1.5', '1e3', '-1', ' 100', '+5'];
    for (const value of invalidStrings) {
      assert.throws(
        () => resolveMcpHttpRateLimitPerMinute({ envValue: value }),
        /Invalid MCP HTTP rate limit/u,
        `env value ${JSON.stringify(value)}`,
      );
    }
    assert.throws(
      () =>
        resolveMcpHttpRateLimitPerMinute({
          envValue: String(MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING + 1),
        }),
      /Invalid MCP HTTP rate limit/u,
    );
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () => resolveMcpHttpRateLimitPerMinute({ serverOption: value }),
        /Invalid MCP HTTP rate limit/u,
        `server option ${String(value)}`,
      );
    }
    assert.throws(
      () =>
        resolveMcpHttpRateLimitPerMinute({
          serverOption: MCP_HTTP_RATE_LIMIT_PER_MINUTE_CEILING + 1,
        }),
      /Invalid MCP HTTP rate limit/u,
    );
  });

  it('fails createHttpMcpHandler startup for an invalid effective environment value', () => {
    const previous = process.env.MCP_HTTP_RATE_LIMIT_PER_MINUTE;
    process.env.MCP_HTTP_RATE_LIMIT_PER_MINUTE = '-5';
    try {
      assert.throws(
        () =>
          createHttpMcpHandler({
            host: '127.0.0.1',
            registry: createSessionRegistry({ ttlMs: 0 }),
            multiSystem: { systems: {}, resolve: () => undefined },
            log: noopLog,
          }),
        /Invalid MCP HTTP rate limit/u,
      );
    } finally {
      if (previous === undefined) {
        delete process.env.MCP_HTTP_RATE_LIMIT_PER_MINUTE;
      } else {
        process.env.MCP_HTTP_RATE_LIMIT_PER_MINUTE = previous;
      }
    }
  });
});

describe('trusted-proxy configuration resolution', () => {
  it('uses truthy environment only when no explicit value exists', () => {
    assert.equal(resolveMcpHttpTrustProxy({ envValue: '1' }), true);
    assert.equal(resolveMcpHttpTrustProxy({ envValue: 'true' }), true);
    assert.equal(resolveMcpHttpTrustProxy({ envValue: 'yes' }), true);
    assert.equal(resolveMcpHttpTrustProxy({ envValue: 'on' }), true);
    assert.equal(resolveMcpHttpTrustProxy({ envValue: '0' }), false);
    assert.equal(resolveMcpHttpTrustProxy({ envValue: 'false' }), false);
    assert.equal(resolveMcpHttpTrustProxy(), false);
  });

  it('lets an explicit false server/CLI value win over a truthy environment', () => {
    assert.equal(
      resolveMcpHttpTrustProxy({ explicitValue: false, envValue: '1' }),
      false,
    );
    assert.equal(
      resolveMcpHttpTrustProxy({ explicitValue: true, envValue: '0' }),
      true,
    );
  });
});

describe('client IP key normalization', () => {
  it('keys IPv4 addresses in canonical form', () => {
    assert.equal(normalizeClientIpKey('192.168.1.10'), '192.168.1.10');
    assert.equal(normalizeClientIpKey('127.0.0.1'), '127.0.0.1');
  });

  it('shares one bucket for IPv4 and IPv4-mapped IPv6 forms', () => {
    const v4 = normalizeClientIpKey('203.0.113.7');
    const mapped = normalizeClientIpKey('::ffff:203.0.113.7');
    const mappedHex = normalizeClientIpKey('::ffff:cb00:7107');
    assert.equal(mapped, v4);
    assert.equal(mappedHex, v4);
  });

  it('shares one /56 bucket for IPv6 rotation inside the prefix and distinguishes outside it', () => {
    const base = '2001:db8:abcd:1200::1';
    const rotated = '2001:db8:abcd:12ff:ffff:ffff:ffff:ffff';
    const outside = '2001:db8:abcd:1300::1';
    const baseKey = normalizeClientIpKey(base);
    assert.equal(
      normalizeClientIpKey(rotated),
      baseKey,
      'rotation inside the same /56 shares the bucket',
    );
    assert.notEqual(
      normalizeClientIpKey(outside),
      baseKey,
      'an address outside the /56 is a distinct bucket',
    );
    assert.match(baseKey, /^v6\/56:/u);
    // The /56 boundary is bit 56: the high byte of the fourth 16-bit group
    // is inside the prefix, the low byte is not.
    assert.equal(
      normalizeClientIpKey('2001:db8:abcd:12aa::1'),
      normalizeClientIpKey('2001:db8:abcd:12bb::2'),
      'low-byte variation in the fourth group stays inside the /56',
    );
  });

  it('shares one unknown bucket for missing or unparseable addresses', () => {
    assert.equal(normalizeClientIpKey(undefined), 'unknown');
    assert.equal(normalizeClientIpKey('not-an-ip'), 'unknown');
    assert.equal(normalizeClientIpKey(''), 'unknown');
  });
});

function mockReq(input: {
  remoteAddress?: string;
  xff?: string;
}): http.IncomingMessage {
  return {
    socket: { remoteAddress: input.remoteAddress },
    headers: input.xff === undefined ? {} : { 'x-forwarded-for': input.xff },
  } as unknown as http.IncomingMessage;
}

describe('clientIpKeyFromRequest trusted-proxy behavior', () => {
  it('ignores X-Forwarded-For by default', () => {
    const req = mockReq({ remoteAddress: '10.0.0.1', xff: '8.8.8.8' });
    assert.equal(clientIpKeyFromRequest(req, false), '10.0.0.1');
  });

  it('uses the leftmost XFF entry when the opt-in is enabled', () => {
    const req = mockReq({
      remoteAddress: '10.0.0.1',
      xff: '8.8.8.8, 10.1.1.1, 10.2.2.2',
    });
    assert.equal(clientIpKeyFromRequest(req, true), '8.8.8.8');
  });

  it('fails closed to the socket address on malformed forwarding input', () => {
    for (const xff of ['garbage', '', '999.1.1.1', '8.8.8.8, garbage']) {
      const req = mockReq({ remoteAddress: '10.0.0.1', xff });
      const key = clientIpKeyFromRequest(req, true);
      if (xff === '8.8.8.8, garbage') {
        // The leftmost entry is valid — later garbage is never consulted.
        assert.equal(key, '8.8.8.8');
      } else {
        assert.equal(
          key,
          '10.0.0.1',
          `malformed XFF ${JSON.stringify(xff)} must fall back to the socket address`,
        );
      }
    }
    const noXff = mockReq({ remoteAddress: '10.0.0.1' });
    assert.equal(clientIpKeyFromRequest(noXff, true), '10.0.0.1');
  });

  it('normalizes forwarded IPv6 clients into /56 buckets', () => {
    const req = mockReq({
      remoteAddress: '10.0.0.1',
      xff: '2001:db8:abcd:1200::99',
    });
    assert.equal(
      clientIpKeyFromRequest(req, true),
      normalizeClientIpKey('2001:db8:abcd:12ff::1'),
    );
  });
});

describe('FixedWindowRateLimiter window semantics', () => {
  it('enforces the cap within one window and resets on rollover with an injectable clock', () => {
    let nowMs = 30_000; // middle of window [0, 60000)
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 2,
      now: () => nowMs,
    });
    const first = limiter.check('k');
    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);
    // 30 seconds remain in the window.
    assert.equal(first.resetSeconds, 30);
    const second = limiter.check('k');
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);
    const third = limiter.check('k');
    assert.equal(third.allowed, false, 'cap+1 is rejected');
    assert.equal(third.remaining, 0);
    // Roll into the next fixed window: full allowance is restored.
    nowMs = 60_000;
    const fourth = limiter.check('k');
    assert.equal(fourth.allowed, true);
    assert.equal(fourth.remaining, 1);
    assert.equal(fourth.resetSeconds, 60);
  });

  it('derives resetSeconds from the window end at boundary instants', () => {
    let nowMs = 0;
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 1,
      now: () => nowMs,
    });
    const atStart = limiter.check('k');
    assert.equal(atStart.resetSeconds, 60);
    nowMs = 59_999;
    const beforeEnd = limiter.check('k');
    assert.equal(beforeEnd.resetSeconds, 1);
  });

  it('does not reset an exhausted bucket when the clock steps backward across a boundary', () => {
    let nowMs = 61_000; // window [60000, 120000)
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 1,
      now: () => nowMs,
    });
    assert.equal(limiter.check('k').allowed, true);
    // A backwards wall-clock step must not lower the fixed-window boundary
    // and grant a fresh allowance before the window has elapsed.
    nowMs = 59_999;
    assert.equal(limiter.check('k').allowed, false);
    // Forward rollover still restores the allowance.
    nowMs = 120_000;
    assert.equal(limiter.check('k').allowed, true);
  });

  it('keeps memory bounded under key churn with deterministic expiry cleanup', () => {
    let nowMs = 0;
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 1,
      now: () => nowMs,
      maxKeys: 64,
    });
    for (let i = 0; i < 500; i++) {
      limiter.check(`key-${i}`);
    }
    assert.equal(
      (limiter as unknown as { entries: Map<string, unknown> }).entries.size <=
        64,
      true,
      'same-window key churn is capacity-bounded',
    );
    // After rollover, expired windows are purged first, so memory collapses
    // back to only the newly inserted keys.
    nowMs = 60_000;
    limiter.check('fresh');
    const size = (limiter as unknown as { entries: Map<string, unknown> })
      .entries.size;
    assert.equal(size <= 64, true);
  });

  it('sweeps expired entries at most once per window under repeated overflow keys', () => {
    let nowMs = 0;
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 1,
      now: () => nowMs,
      maxKeys: 4,
    });
    type LimiterInternals = {
      entries: Map<string, unknown>;
      purgeExpired: (currentWindowStart: number) => void;
    };
    const internals = limiter as unknown as LimiterInternals;
    const originalPurge = internals.purgeExpired;
    let sweeps = 0;
    internals.purgeExpired = (currentWindowStart: number) => {
      sweeps += 1;
      originalPurge.call(limiter, currentWindowStart);
    };

    assert.equal(limiter.check('victim').allowed, true);
    assert.equal(limiter.check('churn-1').allowed, true);
    assert.equal(limiter.check('churn-2').allowed, true);
    assert.equal(limiter.check('overflow-first').allowed, true);
    const sweepsAfterFirstOverflow = sweeps;
    for (let i = 0; i < 20; i++) {
      limiter.check(`overflow-repeat-${i}`);
    }
    assert.equal(
      sweeps,
      sweepsAfterFirstOverflow,
      'repeated same-window overflow misses must not resweep the bounded store',
    );

    nowMs = 60_000;
    limiter.check('fresh-window-key');
    assert.equal(
      sweeps,
      sweepsAfterFirstOverflow + 1,
      'the first missing key in a later window still triggers expiry cleanup',
    );
  });

  it('does not evict or reset active client buckets under same-window key churn', () => {
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 1,
      maxKeys: 4,
    });
    assert.equal(limiter.check('victim').allowed, true);
    assert.equal(limiter.check('churn-1').allowed, true);
    assert.equal(limiter.check('churn-2').allowed, true);
    // With one overflow slot reserved, regular capacity is now full. Further
    // distinct keys share the overflow bucket instead of evicting the victim.
    assert.equal(limiter.check('churn-3').allowed, true);
    assert.equal(
      limiter.check('churn-4').allowed,
      false,
      'overflow keys aggregate under one bounded bucket',
    );
    assert.equal(
      limiter.check('victim').allowed,
      false,
      'the established victim bucket was not reset by key churn',
    );
  });

  it('tracks independent keys independently', () => {
    const limiter = new FixedWindowRateLimiter({ limitPerMinute: 1 });
    assert.equal(limiter.check('a').allowed, true);
    assert.equal(limiter.check('a').allowed, false);
    assert.equal(limiter.check('b').allowed, true);
  });
});

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

async function request(input: {
  port: number;
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<RawResponse> {
  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: input.port,
        path: input.path ?? '/mcp',
        method: input.method ?? 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...input.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (input.body !== undefined) req.write(input.body);
    req.end();
  });
}

/** A non-initialize JSON body that reaches normal routing (400 response). */
const PROBE_BODY = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/list',
  params: {},
});

/**
 * Rate-limit integration assertions must not depend on whether a real clock
 * minute rolls over in the middle of a test. Only `performance.now` is mocked;
 * socket and timeout machinery continues to use real timers. Cleanup restores
 * the real clock even when server startup fails.
 */
function useControlledPerformanceClock(
  cleanups: Array<() => Promise<void>>,
): void {
  const currentMs = 60_000;
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => currentMs);
  cleanups.push(async () => {
    spy.mockRestore();
  });
}

describe('MCP HTTP edge rate limiting (in-process loopback)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    const pending = cleanups.splice(0);
    await Promise.all(pending.map(async (cleanup) => await cleanup()));
  });

  async function startPlainHandler(
    options: Partial<HttpServerOptions> = {},
  ): Promise<{ port: number; handler: HttpMcpHandler }> {
    const handler = createHttpMcpHandler({
      host: '127.0.0.1',
      registry: createSessionRegistry({ ttlMs: 0 }),
      multiSystem: { systems: {}, resolve: () => undefined },
      log: noopLog,
      ...options,
    });
    const listener = http.createServer((req, res) => {
      void handler.handle(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      listener.listen(0, '127.0.0.1', () => resolve());
      listener.once('error', reject);
    });
    cleanups.push(async () => {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      await handler.close();
    });
    const address = listener.address();
    return {
      port: typeof address === 'object' && address ? address.port : 0,
      handler,
    };
  }

  it('passes requests at the cap through to normal handling with RateLimit headers', async () => {
    useControlledPerformanceClock(cleanups);
    const { port } = await startPlainHandler({
      mcpHttpRateLimitPerMinute: 2,
    });
    for (let i = 0; i < 2; i++) {
      const res = await request({ port, body: PROBE_BODY });
      assert.notEqual(res.status, 429, `request ${i + 1} at the cap passes`);
      assert.equal(res.status, 400, 'normal routing still applies');
      assert.equal(res.headers['ratelimit-limit'], '2');
      assert.equal(res.headers['ratelimit-remaining'], String(1 - i));
      const reset = Number(res.headers['ratelimit-reset']);
      assert.equal(
        Number.isInteger(reset) && reset >= 1 && reset <= 60,
        true,
        'reset is a positive bounded window value',
      );
    }
  });

  it('rejects cap+1 with a deterministic 429 carrying required headers and no payload echo', async () => {
    useControlledPerformanceClock(cleanups);
    const { port } = await startPlainHandler({
      mcpHttpRateLimitPerMinute: 1,
    });
    const marker = 'echo-marker-payload';
    await request({ port, body: PROBE_BODY });
    const res = await request({ port, body: `${PROBE_BODY}${marker}` });
    assert.equal(res.status, 429);
    assert.equal(res.headers['ratelimit-limit'], '1');
    assert.equal(res.headers['ratelimit-remaining'], '0');
    const reset = Number(res.headers['ratelimit-reset']);
    assert.equal(Number.isInteger(reset) && reset >= 1 && reset <= 60, true);
    assert.equal(
      res.headers['retry-after'],
      res.headers['ratelimit-reset'],
      'Retry-After matches the window reset',
    );
    assert.equal(res.headers['connection'], 'close');
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(res.headers[name], value, `${name} present on 429`);
    }
    const parsed = JSON.parse(res.body) as {
      error?: { code?: number; message?: string };
    };
    assert.equal(parsed.error?.message, 'Rate limit exceeded');
    assert.equal(
      res.body.includes(marker),
      false,
      'the 429 must not echo request payload bytes',
    );
  });

  it('rejects over-limit requests before authentication', async () => {
    useControlledPerformanceClock(cleanups);
    const { port } = await startPlainHandler({
      mcpHttpRateLimitPerMinute: 1,
      authMode: 'bearer',
      authToken: 'secret-token',
    });
    // First request consumes the bucket even though auth rejects it.
    const first = await request({ port, body: PROBE_BODY });
    assert.equal(first.status, 401, 'auth still applies to in-cap requests');
    // The over-limit request carries no credentials at all: a 429 proves the
    // limiter ran before any credential validation (which would 401).
    const second = await request({ port, body: PROBE_BODY });
    assert.equal(second.status, 429);
    // And a wrong-credential over-limit request is likewise 429, not 401.
    const third = await request({
      port,
      body: PROBE_BODY,
      headers: { authorization: 'Bearer wrong' },
    });
    assert.equal(third.status, 429);
  });

  it('does not consume the bucket for healthz, non-MCP 404, Host rejection, or CORS preflight', async () => {
    useControlledPerformanceClock(cleanups);
    const { port } = await startPlainHandler({
      mcpHttpRateLimitPerMinute: 2,
      allowedOrigins: ['https://example.test'],
    });
    const health = await request({
      port,
      method: 'GET',
      path: '/healthz',
    });
    assert.equal(health.status, 200);
    const notFound = await request({ port, method: 'GET', path: '/nope' });
    assert.equal(notFound.status, 404);
    const hostRejected = await request({
      port,
      body: PROBE_BODY,
      headers: { host: 'evil.example' },
    });
    assert.equal(hostRejected.status, 403);
    const preflight = await request({
      port,
      method: 'OPTIONS',
      headers: {
        origin: 'https://example.test',
        'access-control-request-method': 'POST',
      },
    });
    assert.equal(preflight.status, 204);
    // None of the four control-plane/not-found requests above may have
    // consumed the two-slot MCP bucket: two in-cap /mcp requests still pass.
    for (let i = 0; i < 2; i++) {
      const res = await request({ port, body: PROBE_BODY });
      assert.notEqual(res.status, 429, `in-cap request ${i + 1} passes`);
    }
    const overCap = await request({ port, body: PROBE_BODY });
    assert.equal(overCap.status, 429, 'the third /mcp request trips the cap');
  });

  it('never limits when the effective value is 0', async () => {
    const { port } = await startPlainHandler({
      mcpHttpRateLimitPerMinute: 0,
    });
    for (let i = 0; i < 15; i++) {
      const res = await request({ port, body: PROBE_BODY });
      assert.notEqual(res.status, 429);
      assert.equal(
        res.headers['ratelimit-limit'],
        undefined,
        'no RateLimit headers are emitted when disabled',
      );
    }
  });

  it('keeps counting trusted-proxy clients by their forwarded key', async () => {
    useControlledPerformanceClock(cleanups);
    const { port } = await startPlainHandler({
      mcpHttpRateLimitPerMinute: 1,
      trustProxy: true,
    });
    const first = await request({
      port,
      body: PROBE_BODY,
      headers: { 'x-forwarded-for': '198.51.100.1' },
    });
    assert.notEqual(first.status, 429);
    // A different forwarded client has its own bucket.
    const other = await request({
      port,
      body: PROBE_BODY,
      headers: { 'x-forwarded-for': '198.51.100.2' },
    });
    assert.notEqual(other.status, 429);
    // The first forwarded client is now over its cap.
    const overCap = await request({
      port,
      body: PROBE_BODY,
      headers: { 'x-forwarded-for': '198.51.100.1' },
    });
    assert.equal(overCap.status, 429);
  });

  it('ignores X-Forwarded-For by default so clients cannot rotate keys', async () => {
    useControlledPerformanceClock(cleanups);
    const { port } = await startPlainHandler({
      mcpHttpRateLimitPerMinute: 1,
    });
    await request({
      port,
      body: PROBE_BODY,
      headers: { 'x-forwarded-for': '198.51.100.1' },
    });
    // Without the opt-in the socket address keys the bucket, so header
    // rotation must not reset the allowance.
    const rotated = await request({
      port,
      body: PROBE_BODY,
      headers: { 'x-forwarded-for': '198.51.100.99' },
    });
    assert.equal(rotated.status, 429);
  });

  it('honors MCP_TRUST_PROXY for embedded handlers when no explicit option exists', async () => {
    useControlledPerformanceClock(cleanups);
    const previous = process.env.MCP_TRUST_PROXY;
    process.env.MCP_TRUST_PROXY = '1';
    try {
      const { port } = await startPlainHandler({
        mcpHttpRateLimitPerMinute: 1,
      });
      const first = await request({
        port,
        body: PROBE_BODY,
        headers: { 'x-forwarded-for': '198.51.100.1' },
      });
      assert.notEqual(first.status, 429);
      // If the embedded handler ignored the env opt-in, this second forwarded
      // identity would already be 429 because both requests share the socket
      // key. A pass proves per-forwarded-client keying is active.
      const second = await request({
        port,
        body: PROBE_BODY,
        headers: { 'x-forwarded-for': '198.51.100.2' },
      });
      assert.notEqual(second.status, 429);
      const overCap = await request({
        port,
        body: PROBE_BODY,
        headers: { 'x-forwarded-for': '198.51.100.1' },
      });
      assert.equal(overCap.status, 429);
    } finally {
      if (previous === undefined) {
        delete process.env.MCP_TRUST_PROXY;
      } else {
        process.env.MCP_TRUST_PROXY = previous;
      }
    }
  });

  it('lets an explicit false embedded trustProxy option win over MCP_TRUST_PROXY', async () => {
    useControlledPerformanceClock(cleanups);
    const previous = process.env.MCP_TRUST_PROXY;
    process.env.MCP_TRUST_PROXY = '1';
    try {
      const { port } = await startPlainHandler({
        mcpHttpRateLimitPerMinute: 1,
        trustProxy: false,
      });
      await request({
        port,
        body: PROBE_BODY,
        headers: { 'x-forwarded-for': '198.51.100.1' },
      });
      const rotated = await request({
        port,
        body: PROBE_BODY,
        headers: { 'x-forwarded-for': '198.51.100.2' },
      });
      assert.equal(
        rotated.status,
        429,
        'explicit false keeps socket keying despite the environment',
      );
    } finally {
      if (previous === undefined) {
        delete process.env.MCP_TRUST_PROXY;
      } else {
        process.env.MCP_TRUST_PROXY = previous;
      }
    }
  });
});

describe('MCP HTTP 429 connection-close semantics (raw socket)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    const pending = cleanups.splice(0);
    await Promise.all(pending.map(async (cleanup) => await cleanup()));
  });

  async function startPlainHandler(
    options: Partial<HttpServerOptions> = {},
  ): Promise<number> {
    const handler = createHttpMcpHandler({
      host: '127.0.0.1',
      registry: createSessionRegistry({ ttlMs: 0 }),
      multiSystem: { systems: {}, resolve: () => undefined },
      log: noopLog,
      ...options,
    });
    const listener = http.createServer((req, res) => {
      void handler.handle(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      listener.listen(0, '127.0.0.1', () => resolve());
      listener.once('error', reject);
    });
    cleanups.push(async () => {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      await handler.close();
    });
    const address = listener.address();
    return typeof address === 'object' && address ? address.port : 0;
  }

  it('closes the socket after a 429 even when the upload never terminates', async () => {
    useControlledPerformanceClock(cleanups);
    const port = await startPlainHandler({ mcpHttpRateLimitPerMinute: 1 });
    // Consume the single-slot bucket with a normal request first.
    const warm = await request({ port, body: PROBE_BODY });
    assert.notEqual(warm.status, 429);

    const probe = await new Promise<{
      rawResponse: string;
      socketClosed: boolean;
    }>((resolve, reject) => {
      let rawResponse = '';
      let dripTimer: NodeJS.Timeout | undefined;
      const socket = net.connect(port, '127.0.0.1', () => {
        // Content-Length deliberately larger than what we ever send: the
        // upload stays genuinely in-progress.
        socket.write(
          'POST /mcp HTTP/1.1\r\n' +
            `host: 127.0.0.1:${port}\r\n` +
            'content-type: application/json\r\n' +
            'accept: application/json, text/event-stream\r\n' +
            'content-length: 100000\r\n' +
            '\r\n' +
            '{"jsonrpc":"2.0",',
        );
        dripTimer = setInterval(() => {
          try {
            socket.write('"x":');
          } catch {
            // peer already closed; the close handler resolves the probe
          }
        }, 40);
        dripTimer.unref();
      });
      socket.on('data', (chunk: Buffer) => {
        rawResponse += chunk.toString('latin1');
      });
      socket.on('error', (error) => {
        if (rawResponse.length === 0) reject(error);
      });
      const timer = setTimeout(() => {
        if (dripTimer) clearInterval(dripTimer);
        socket.destroy();
        resolve({ rawResponse, socketClosed: false });
      }, 4000);
      timer.unref();
      socket.on('close', () => {
        if (dripTimer) clearInterval(dripTimer);
        clearTimeout(timer);
        resolve({ rawResponse, socketClosed: true });
      });
    });

    const head = probe.rawResponse.split('\r\n\r\n')[0] ?? '';
    assert.equal(
      head.startsWith('HTTP/1.1 429'),
      true,
      `expected 429, got: ${head.split('\r\n')[0]}`,
    );
    assert.match(
      head,
      /^connection:\s*close$/imu,
      `response must carry 'Connection: close', got head: ${head}`,
    );
    assert.match(head, /^retry-after:\s*\d+$/imu);
    assert.match(head, /^ratelimit-limit:\s*1$/imu);
    assert.equal(
      probe.socketClosed,
      true,
      'server must close the socket after a 429 even though the request body never terminated',
    );
  });
});
