import { createServer as httpCreateServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createAdtProxy } from './proxy';
import type { Logger } from './types';

/** Logger that swallows everything so test output stays pristine. */
const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

const CLEANUPS: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(CLEANUPS.splice(0).map((stop) => stop()));
});

/** Recorded view of the last request a downstream server handled. */
interface DownstreamRecord {
  method?: string;
  url?: string;
  body: string;
}

/**
 * Start a mock downstream SAP server that records the last request body and
 * always replies 200 JSON.
 */
async function startDownstream(): Promise<{
  record: DownstreamRecord;
  url: string;
}> {
  const record: DownstreamRecord = { body: '' };
  const server: Server = httpCreateServer((req, res) => {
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
  const proxy = createAdtProxy({ logger: silentLogger, ...config });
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
    expect(downstream.record.body).toBe('');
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
    expect(downstream.record.body).toBe('');
  });
});
