import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { SapRequestSemaphore } from '@abapify/adt-client';
import {
  createDestinationContextRegistry,
  createHttpMcpHandler,
} from '@abapify/adt-mcp';
import { startAdtServer } from '../src/server.js';

vi.mock('@abapify/adt-mcp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@abapify/adt-mcp')>();
  return {
    ...actual,
    createHttpMcpHandler: vi.fn(actual.createHttpMcpHandler),
  };
});

test('passes the configured shared semaphore into the embedded HTTP MCP handler', async () => {
  const sapRequestSemaphore = new SapRequestSemaphore(1);
  const destinationRegistry = createDestinationContextRegistry({
    leaseProvider: {
      acquire: () => Promise.reject(new Error('unused lease provider')),
    },
    contextFactory: {
      create: () => Promise.reject(new Error('unused context factory')),
    },
    ttlMs: 0,
  });

  const server = await startAdtServer({
    operations: {
      listDestinations: async () => [],
      listTransports: async () => [],
      searchPackages: async () => [],
      searchObjects: async () => [],
    },
    host: '127.0.0.1',
    port: 0,
    mcp: {
      invocationVerifier: {
        verify: async () => undefined,
      },
      destinationRegistry,
      resolveFrozenSource: async () => {
        throw new Error('unused frozen source resolver');
      },
      sapRequestSemaphore,
    },
    sourceCapabilitiesSecret: 'test',
  });

  try {
    const handlerOptions = vi.mocked(createHttpMcpHandler).mock.calls[0]?.[0];
    assert.ok(handlerOptions);
    assert.strictEqual(handlerOptions.sapRequestSemaphore, sapRequestSemaphore);
  } finally {
    await server.close();
  }
});
