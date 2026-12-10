/**
 * Regression tests for bounded MCP HTTP admission and baseline security
 * headers. These tests use only in-process loopback HTTP/HTTPS composition;
 * no live SAP or BTP system is involved.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { describe, it, afterEach } from 'vitest';
import {
  createHttpMcpHandler,
  DEFAULT_MAX_REQUEST_BODY_BYTES,
  MAX_REQUEST_BODY_BYTES_CEILING,
  resolveMaxRequestBodyBytes,
  type HttpMcpHandler,
  type HttpServerOptions,
} from '../src/lib/http/server.js';
import { createSessionRegistry } from '../src/lib/session/registry.js';
import { startTestServer, tlsFetch } from './_tls-fixtures.js';

const noopLog = () => undefined;

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

function assertSecurityHeaders(headers: Headers): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(headers.get(name), value, `${name} must be present`);
  }
}

describe('MCP HTTP body-limit configuration', () => {
  it('uses the 100 KiB default and exact precedence chain', () => {
    assert.equal(resolveMaxRequestBodyBytes(), DEFAULT_MAX_REQUEST_BODY_BYTES);
    assert.equal(DEFAULT_MAX_REQUEST_BODY_BYTES, 102400);
    assert.equal(
      resolveMaxRequestBodyBytes({ envValue: '2048' }),
      2048,
      'environment is used when no higher-precedence value exists',
    );
    assert.equal(
      resolveMaxRequestBodyBytes({ cliValue: '4096', envValue: '2048' }),
      4096,
      'CLI wins over environment',
    );
    assert.equal(
      resolveMaxRequestBodyBytes({
        serverOption: 8192,
        cliValue: '4096',
        envValue: '2048',
      }),
      8192,
      'explicit server option wins over CLI and environment',
    );
    assert.equal(
      resolveMaxRequestBodyBytes({
        serverOption: MAX_REQUEST_BODY_BYTES_CEILING,
      }),
      MAX_REQUEST_BODY_BYTES_CEILING,
    );
  });

  it('fails closed for empty, malformed, non-positive, non-finite, and over-ceiling values', () => {
    const invalidStrings = ['', 'abc', '1.5', '1e5', '-1', ' 1024'];
    for (const value of invalidStrings) {
      assert.throws(
        () => resolveMaxRequestBodyBytes({ envValue: value }),
        /Invalid MCP maximum request body size/u,
        `env value ${JSON.stringify(value)}`,
      );
    }
    assert.throws(
      () =>
        resolveMaxRequestBodyBytes({
          envValue: String(MAX_REQUEST_BODY_BYTES_CEILING + 1),
        }),
      /Invalid MCP maximum request body size/u,
    );
    for (const value of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () => resolveMaxRequestBodyBytes({ serverOption: value }),
        /Invalid MCP maximum request body size/u,
        `server option ${String(value)}`,
      );
    }
    assert.throws(
      () =>
        resolveMaxRequestBodyBytes({
          serverOption: MAX_REQUEST_BODY_BYTES_CEILING + 1,
        }),
      /Invalid MCP maximum request body size/u,
    );
  });

  it('fails createHttpMcpHandler startup for an invalid effective environment value', () => {
    const previous = process.env.MCP_MAX_REQUEST_BODY_BYTES;
    process.env.MCP_MAX_REQUEST_BODY_BYTES = '0';
    try {
      assert.throws(
        () =>
          createHttpMcpHandler({
            host: '127.0.0.1',
            registry: createSessionRegistry({ ttlMs: 0 }),
            multiSystem: { systems: {}, resolve: () => undefined },
            log: noopLog,
          }),
        /Invalid MCP maximum request body size/u,
      );
    } finally {
      if (previous === undefined) {
        delete process.env.MCP_MAX_REQUEST_BODY_BYTES;
      } else {
        process.env.MCP_MAX_REQUEST_BODY_BYTES = previous;
      }
    }
  });
});

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

async function rawPost(
  port: number,
  chunks: string[],
  headers: Record<string, string> = {},
): Promise<RawResponse> {
  return await new Promise((resolve, reject) => {
    let sawResponse = false;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/mcp',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...headers,
        },
      },
      (res) => {
        sawResponse = true;
        const responseChunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => responseChunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(responseChunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', (error) => {
      if (!sawResponse) reject(error);
    });
    for (const chunk of chunks) req.write(chunk);
    req.end();
  });
}

async function rawSessionRequest(
  port: number,
  method: 'GET' | 'DELETE',
  sessionId: string,
): Promise<RawResponse> {
  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/mcp',
        method,
        headers: {
          accept: 'application/json, text/event-stream',
          'mcp-session-id': sessionId,
        },
      },
      (res) => {
        const responseChunks: Buffer[] = [];
        const finish = (): void => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(responseChunks).toString('utf8'),
          });
        };
        res.on('data', (chunk: Buffer) => responseChunks.push(chunk));
        res.on('end', finish);
        if (method === 'GET') {
          // A session GET is an intentionally long-lived SSE stream. The
          // admission contract concerns headers/status compatibility, not
          // stream termination, so observe the opening bytes/status and close
          // the client side of this test stream.
          res.once('data', () => {
            finish();
            req.destroy();
          });
          setTimeout(() => {
            if (res.destroyed) return;
            finish();
            req.destroy();
          }, 100).unref();
        }
      },
    );
    req.on('error', reject);
    req.end();
  });
}

interface RawSocketProbeResult {
  rawResponse: string;
  /** True when the peer (server) closed the socket before the timeout. */
  socketClosed: boolean;
}

/**
 * Drive `POST /mcp` over a raw TCP socket whose request body deliberately
 * never terminates. Optional `dripChunk` bytes are re-written periodically so
 * the upload stays genuinely in-progress rather than merely paused. The probe
 * resolves when the server closes the socket or the timeout elapses, which is
 * what distinguishes an actual connection close from a bare header promise.
 */
async function rawSocketNonterminatingPost(input: {
  port: number;
  head: string;
  initialWrites: string[];
  drip?: string;
  timeoutMs?: number;
}): Promise<RawSocketProbeResult> {
  const timeoutMs = input.timeoutMs ?? 4000;
  return await new Promise((resolve, reject) => {
    let rawResponse = '';
    let dripTimer: NodeJS.Timeout | undefined;
    const socket = net.connect(input.port, '127.0.0.1', () => {
      socket.write(input.head);
      for (const write of input.initialWrites) socket.write(write);
      if (input.drip !== undefined) {
        const drip = input.drip;
        dripTimer = setInterval(() => {
          try {
            socket.write(drip);
          } catch {
            // peer already closed; the close handler resolves the probe
          }
        }, 40);
        dripTimer.unref();
      }
    });
    socket.on('data', (chunk: Buffer) => {
      rawResponse += chunk.toString('latin1');
    });
    socket.on('error', (error) => {
      // ECONNRESET after the server closes is a valid close outcome; the
      // close handler below still fires and resolves the probe. Reject only
      // errors that happen before any admission response bytes exist.
      if (rawResponse.length === 0) reject(error);
    });
    const timer = setTimeout(() => {
      if (dripTimer) clearInterval(dripTimer);
      socket.destroy();
      resolve({ rawResponse, socketClosed: false });
    }, timeoutMs);
    timer.unref();
    socket.on('close', () => {
      if (dripTimer) clearInterval(dripTimer);
      clearTimeout(timer);
      resolve({ rawResponse, socketClosed: true });
    });
  });
}

function assertConnectionCloseContract(
  probe: RawSocketProbeResult,
  expectedStatus: string,
): void {
  const head = probe.rawResponse.split('\r\n\r\n')[0] ?? '';
  assert.equal(
    head.startsWith(`HTTP/1.1 ${expectedStatus}`),
    true,
    `expected status ${expectedStatus}, got: ${head.split('\r\n')[0]}`,
  );
  assert.match(
    head,
    /^connection:\s*close$/imu,
    `response must carry 'Connection: close', got head: ${head}`,
  );
  assert.equal(
    probe.socketClosed,
    true,
    'server must close the socket after an early admission rejection even though the request body never terminated',
  );
}

describe('MCP HTTP admission and security headers', () => {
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
      await handler.close();
      if (listener.listening) {
        await new Promise<void>((resolve, reject) => {
          listener.close((error) => (error ? reject(error) : resolve()));
        });
      }
    });
    return {
      port: (listener.address() as { port: number }).port,
      handler,
    };
  }

  it('rejects a chunked over-limit stream with deterministic 413 and no payload echo', async () => {
    const { port } = await startPlainHandler({ maxRequestBodyBytes: 32 });
    const marker = 'SECRET_PAYLOAD_MARKER';
    const response = await rawPost(port, [
      '{"jsonrpc":"2.0","id":1,"method":"',
      `${marker}`,
      '","params":{}}',
    ]);

    assert.equal(response.status, 413);
    assert.equal(response.headers['content-type'], 'application/json');
    const payload = JSON.parse(response.body) as {
      error?: { message?: string; data?: { maxBytes?: number } };
    };
    assert.equal(payload.error?.data?.maxBytes, 32);
    assert.match(payload.error?.message ?? '', /32 bytes/u);
    assert.equal(response.body.includes(marker), false);
    assert.equal(
      response.headers.connection,
      'close',
      'early admission rejection must close the connection',
    );
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(response.headers[name], value);
    }
    assert.equal(response.headers['strict-transport-security'], undefined);
  });

  it('rejects a declared over-limit content length before parsing', async () => {
    const { port } = await startPlainHandler({ maxRequestBodyBytes: 16 });
    const marker = 'DECLARED_LENGTH_PAYLOAD_MARKER';
    const body = `{"jsonrpc":"2.0","id":1,"method":"${marker}"}`;
    assert.ok(Buffer.byteLength(body) > 16);
    const response = await rawPost(port, [body], {
      'content-length': String(Buffer.byteLength(body)),
    });

    assert.equal(response.status, 413);
    const payload = JSON.parse(response.body) as {
      error?: { data?: { maxBytes?: number } };
    };
    assert.equal(payload.error?.data?.maxBytes, 16);
    assert.equal(response.body.includes(marker), false);
    assert.equal(response.headers.connection, 'close');
  });

  it('rejects compressed or otherwise encoded request bodies with 415 before parsing', async () => {
    const { port } = await startPlainHandler({ maxRequestBodyBytes: 1024 });
    const response = await rawPost(port, ['not-even-valid-gzip'], {
      'content-encoding': 'gzip',
    });

    assert.equal(response.status, 415);
    assert.equal(response.headers['accept-encoding'], 'identity');
    const payload = JSON.parse(response.body) as {
      error?: { message?: string; data?: { acceptedContentEncoding?: string } };
    };
    assert.match(payload.error?.message ?? '', /only identity/u);
    assert.equal(payload.error?.data?.acceptedContentEncoding, 'identity');
    assert.equal(response.body.includes('gzip'), false);
    assert.equal(response.headers.connection, 'close');
  });

  it('treats empty content-encoding list members as no encoding while rejecting actual codings', async () => {
    const { port } = await startPlainHandler();
    const initialize = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'empty-encoding-test', version: '1' },
      },
    });
    const emptyEncoding = await rawPost(port, [initialize], {
      'content-encoding': '',
    });
    assert.equal(emptyEncoding.status, 200);

    const mixedEmpty = await rawPost(port, ['{}'], {
      'content-encoding': ' , ',
    });
    assert.notEqual(mixedEmpty.status, 415);

    const actualCoding = await rawPost(port, ['{}'], {
      'content-encoding': 'identity, br',
    });
    assert.equal(actualCoding.status, 415);
  });

  it('does not echo malformed payload bytes in JSON parse errors', async () => {
    const { port } = await startPlainHandler();
    const marker = 'MALFORMED_PAYLOAD_MARKER';
    const response = await rawPost(port, [`{"jsonrpc":"${marker}",`]);

    assert.equal(response.status, 400);
    const payload = JSON.parse(response.body) as {
      error?: { message?: string };
    };
    assert.equal(payload.error?.message, 'Invalid JSON body');
    assert.equal(response.body.includes(marker), false);
  });

  it('closes the connection on a nonterminating chunked over-limit upload instead of leaving a paused keep-alive socket', async () => {
    const { port } = await startPlainHandler({ maxRequestBodyBytes: 32 });
    // One chunk already crosses the 32-byte cap; the terminating `0\r\n\r\n`
    // is never sent and the client keeps dripping further chunks, so the
    // request body genuinely never terminates.
    const probe = await rawSocketNonterminatingPost({
      port,
      head: [
        'POST /mcp HTTP/1.1',
        'Host: 127.0.0.1',
        'Content-Type: application/json',
        'Accept: application/json, text/event-stream',
        'Transfer-Encoding: chunked',
        '',
        '',
      ].join('\r\n'),
      initialWrites: [`40\r\n${'x'.repeat(64)}\r\n`],
      drip: '1\r\ny\r\n',
    });

    assertConnectionCloseContract(probe, '413');
    assert.equal(
      probe.rawResponse.includes('x'.repeat(64)),
      false,
      'response must not echo payload bytes',
    );
  });

  it('closes the connection on a declared over-limit content-length with an incomplete body', async () => {
    const { port } = await startPlainHandler({ maxRequestBodyBytes: 16 });
    // Declares 1000 bytes but deliberately sends only a fragment and then
    // stalls: admission must reject before reading and the socket must close
    // rather than wait for the rest of the declared body.
    const probe = await rawSocketNonterminatingPost({
      port,
      head: [
        'POST /mcp HTTP/1.1',
        'Host: 127.0.0.1',
        'Content-Type: application/json',
        'Accept: application/json, text/event-stream',
        'Content-Length: 1000',
        '',
        '',
      ].join('\r\n'),
      initialWrites: ['{"jsonrpc":"2.0","id":1,"meth'],
    });

    assertConnectionCloseContract(probe, '413');
  });

  it('closes the connection on a nonterminating encoded upload rejected with 415', async () => {
    const { port } = await startPlainHandler({ maxRequestBodyBytes: 1024 });
    const probe = await rawSocketNonterminatingPost({
      port,
      head: [
        'POST /mcp HTTP/1.1',
        'Host: 127.0.0.1',
        'Content-Type: application/json',
        'Accept: application/json, text/event-stream',
        'Content-Encoding: gzip',
        'Transfer-Encoding: chunked',
        '',
        '',
      ].join('\r\n'),
      initialWrites: [`10\r\n${'z'.repeat(16)}\r\n`],
      drip: '1\r\nz\r\n',
    });

    assertConnectionCloseContract(probe, '415');
    assert.match(probe.rawResponse, /accept-encoding:\s*identity/iu);
  });

  it('keeps normal keep-alive semantics for fully-consumed in-cap JSON parse errors', async () => {
    const { port } = await startPlainHandler();
    const response = await rawPost(port, ['{"jsonrpc":"broken",']);

    assert.equal(response.status, 400);
    assert.notEqual(
      String(response.headers.connection ?? '').toLowerCase(),
      'close',
      'a fully-consumed in-cap parse error must not force connection close',
    );
  });

  it('keeps normal keep-alive semantics for successful uncompressed initialize responses', async () => {
    const { port } = await startPlainHandler();
    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'keepalive-test', version: '1' },
      },
    };
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(initialize),
    });

    assert.equal(response.status, 200);
    assert.notEqual(
      (response.headers.get('connection') ?? '').toLowerCase(),
      'close',
      'successful initialize must remain keep-alive eligible',
    );
    await response.arrayBuffer();
  });

  it('preserves normal uncompressed initialize behavior and applies headers to the session response', async () => {
    const { port } = await startPlainHandler();
    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'admission-test', version: '1' },
      },
    };
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(initialize),
    });

    assert.equal(response.status, 200);
    assert.ok(response.headers.get('mcp-session-id'));
    assertSecurityHeaders(response.headers);
    assert.equal(response.headers.get('strict-transport-security'), null);
    const contentType = response.headers.get('content-type') ?? '';
    assert.ok(
      contentType.includes('application/json') ||
        contentType.includes('text/event-stream'),
      `unexpected initialize content type ${contentType}`,
    );
    await response.arrayBuffer();

    const sessionId = response.headers.get('mcp-session-id');
    assert.ok(sessionId);
    const getResponse = await rawSessionRequest(port, 'GET', sessionId);
    assert.equal(getResponse.status, 200);
    assert.match(
      String(getResponse.headers['content-type'] ?? ''),
      /text\/event-stream/u,
    );
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(getResponse.headers[name], value);
    }

    const deleteResponse = await rawSessionRequest(port, 'DELETE', sessionId);
    assert.equal(deleteResponse.status, 200);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      assert.equal(deleteResponse.headers[name], value);
    }
  });

  it('applies baseline headers consistently to health, auth failure, routing errors, method errors, and CORS preflight', async () => {
    const { port } = await startPlainHandler({
      authMode: 'bearer',
      authToken: 'expected',
      allowedOrigins: ['https://client.example'],
    });
    const cases: Array<{
      name: string;
      init: RequestInit;
      path: string;
      status: number;
    }> = [
      {
        name: 'health',
        path: '/healthz',
        init: { method: 'GET' },
        status: 200,
      },
      {
        name: 'auth failure',
        path: '/mcp',
        init: { method: 'POST', body: '{}' },
        status: 401,
      },
      {
        name: '404',
        path: '/missing',
        init: {
          method: 'GET',
          headers: { authorization: 'Bearer expected' },
        },
        status: 404,
      },
      {
        name: '405',
        path: '/mcp',
        init: {
          method: 'PUT',
          headers: { authorization: 'Bearer expected' },
        },
        status: 405,
      },
      {
        name: 'CORS preflight',
        path: '/mcp',
        init: {
          method: 'OPTIONS',
          headers: {
            origin: 'https://client.example',
            'access-control-request-method': 'POST',
          },
        },
        status: 204,
      },
    ];

    for (const testCase of cases) {
      const response = await fetch(
        `http://127.0.0.1:${port}${testCase.path}`,
        testCase.init,
      );
      assert.equal(response.status, testCase.status, testCase.name);
      assertSecurityHeaders(response.headers);
      await response.arrayBuffer();
    }
  });

  it('sends HSTS only on TLS responses while preserving the same baseline', async () => {
    const server = await startTestServer();
    cleanups.push(async () => {
      await server.close();
    });
    const response = await tlsFetch(`https://127.0.0.1:${server.port}/healthz`);
    assert.equal(response.status, 200);
    assertSecurityHeaders(response.headers);
    assert.equal(
      response.headers.get('strict-transport-security'),
      'max-age=15552000',
    );
    await response.arrayBuffer();
  });
});
