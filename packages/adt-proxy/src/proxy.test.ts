import { createServer as httpCreateServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAdtProxy } from './proxy';
import type { Logger } from './types';

/** Messages recorded by {@link capturingLogger}, reset before each test. */
const loggedMessages: string[] = [];

/**
 * Logger that records calls instead of printing them: keeps test output
 * pristine while letting tests assert on the proxy's error reporting.
 */
const capturingLogger: Logger = {
  debug: (msg: string, obj?: unknown) => {
    loggedMessages.push(`[debug] ${msg} ${JSON.stringify(obj ?? '')}`);
  },
  info: (msg: string, obj?: unknown) => {
    loggedMessages.push(`[info] ${msg} ${JSON.stringify(obj ?? '')}`);
  },
  warn: (msg: string, obj?: unknown) => {
    loggedMessages.push(`[warn] ${msg} ${JSON.stringify(obj ?? '')}`);
  },
  error: (msg: string, obj?: unknown) => {
    loggedMessages.push(`[error] ${msg} ${JSON.stringify(obj ?? '')}`);
  },
};

const CLEANUPS: Array<() => Promise<void>> = [];

beforeEach(() => {
  loggedMessages.length = 0;
});

afterEach(async () => {
  await Promise.all(CLEANUPS.splice(0).map((stop) => stop()));
});

/** Recorded view of every request a downstream server has handled. */
interface DownstreamRecord {
  requests: number;
  method?: string;
  url?: string;
  body: string;
}

/**
 * Start a mock downstream SAP server that records every handled request and
 * always replies 200 JSON.
 */
async function startDownstream(): Promise<{
  record: DownstreamRecord;
  url: string;
}> {
  const record: DownstreamRecord = { requests: 0, body: '' };
  const server: Server = httpCreateServer((req, res) => {
    // Counted on entry: even a request that aborts before 'end' was received.
    record.requests += 1;
    let body = '';
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      record.method = req.method;
      record.url = req.url;
      record.body = body;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  CLEANUPS.push(
    () => new Promise<void>((resolve) => server.close(() => resolve())),
  );
  return { record, url: `http://127.0.0.1:${addr.port}` };
}

async function startProxy(config: Parameters<typeof createAdtProxy>[0]) {
  const proxy = createAdtProxy({ logger: capturingLogger, ...config });
  const { port } = await proxy.start();
  CLEANUPS.push(() => proxy.stop());
  return port;
}

async function post(
  port: number,
  path: string,
  body: string,
): Promise<Response> {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

describe('createAdtProxy maxBodySize', () => {
  it('rejects bodies over the configured maxBodySize', async () => {
    const downstream = await startDownstream();
    // A 100-byte body against a 10-byte limit: rejected before reaching SAP.
    const port = await startProxy({
      targetUrl: downstream.url,
      maxBodySize: 10,
    });

    const res = await post(port, '/unmatched-path', 'x'.repeat(100));

    expect(res.status).toBe(500);
    const payload = (await res.json()) as { message?: string };
    expect(payload.message).toContain('exceeds 10 byte limit');
    // The oversized body must never reach the downstream system.
    expect(downstream.record.requests).toBe(0);
    expect(downstream.record.body).toBe('');
    // The rejection is surfaced through the configured logger.
    expect(
      loggedMessages.some((m) => m.includes('exceeds 10 byte limit')),
    ).toBe(true);
  });

  it('keeps the 10 MB default: bodies under the limit are forwarded', async () => {
    const downstream = await startDownstream();
    const port = await startProxy({ targetUrl: downstream.url });

    const body = 'y'.repeat(64 * 1024);
    const res = await post(port, '/unmatched-path', body);

    expect(res.status).toBe(200);
    expect(downstream.record.method).toBe('POST');
    expect(downstream.record.body).toBe(body);
  });

  it('keeps the 10 MB default: bodies over the limit are rejected', async () => {
    const downstream = await startDownstream();
    const port = await startProxy({ targetUrl: downstream.url });

    const res = await post(
      port,
      '/unmatched-path',
      'z'.repeat(10 * 1024 * 1024 + 1),
    );

    expect(res.status).toBe(500);
    const payload = (await res.json()) as { message?: string };
    expect(payload.message).toContain('exceeds 10485760 byte limit');
    expect(downstream.record.requests).toBe(0);
    expect(downstream.record.body).toBe('');
  });

  it('forwards bodies over the 10 MB default when a higher maxBodySize is configured', async () => {
    const downstream = await startDownstream();
    const port = await startProxy({
      targetUrl: downstream.url,
      maxBodySize: 16 * 1024 * 1024,
    });

    // Larger than the 10 MB default: this passes only if the configured
    // 16 MB limit is honored rather than a hardcoded 10 MB cap.
    const body = 'a'.repeat(11 * 1024 * 1024);
    const res = await post(port, '/unmatched-path', body);

    expect(res.status).toBe(200);
    expect(downstream.record.method).toBe('POST');
    expect(downstream.record.body).toBe(body);
    expect(downstream.record.requests).toBe(1);
  });

  it('rejects non-positive or non-finite maxBodySize at construction', () => {
    const targetUrl = 'https://sap.example.com';

    expect(() => createAdtProxy({ targetUrl, maxBodySize: 0 })).toThrow(
      /maxBodySize/,
    );
    expect(() => createAdtProxy({ targetUrl, maxBodySize: -1024 })).toThrow(
      /maxBodySize/,
    );
    expect(() =>
      createAdtProxy({ targetUrl, maxBodySize: Number.NaN }),
    ).toThrow(/maxBodySize/);
  });
});
