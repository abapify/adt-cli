/**
 * Mock ADT HTTP server — shared by MCP and CLI e2e tests.
 *
 * Fixtures are sourced from `@abapify/adt-fixtures` (no inline strings).
 * Routes are declared in `./routes.ts`. Lock/unlock state is tracked in
 * `./lock-registry.ts`. CSRF handling lives in `./csrf.ts`.
 *
 * Usage:
 *   const mock = createMockAdtServer();
 *   const { port } = await mock.start();
 *   // ... run tests against http://localhost:${port}
 *   await mock.stop();
 */

import {
  createServer,
  type Server,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { loadRouteFixtures, matchRoute } from './routes';
import { LockRegistry } from './lock-registry';
import { applyCsrfHeaders, createCsrfState, type CsrfOptions } from './csrf';

export type MockAdtServerOptions = CsrfOptions & {
  /** Treat unknown class metadata reads as absent while tracking POST-created shells. */
  strictClassMetadata?: boolean;
};

export interface MockAdtRequest {
  method: string;
  url: string;
  body: string;
}

export interface MockAdtServer {
  start(): Promise<{ port: number }>;
  stop(): Promise<void>;
  /** Restore preloaded fixtures and clear mutable mock state. */
  reset(): Promise<void>;
  /** Configure task creation for verified no-op regression tests. */
  setTaskCreationMode(mode: 'create' | 'noop'): void;
  /** Access the lock registry (for test assertions). */
  readonly locks: LockRegistry;
  /** Chronological request log for fixture-scoped regression assertions. */
  readonly requests: MockAdtRequest[];
}

export function createMockAdtServer(
  options: MockAdtServerOptions = {},
): MockAdtServer {
  let server: Server | undefined;
  let fixtures: Awaited<ReturnType<typeof loadRouteFixtures>> | undefined;
  const locks = new LockRegistry();
  const requests: MockAdtRequest[] = [];
  const csrf = createCsrfState({ strictSession: options.strictSession });

  return {
    locks,
    requests,
    async start() {
      fixtures = await loadRouteFixtures();
      fixtures.strictClassMetadata = options.strictClassMetadata === true;

      return new Promise<{ port: number }>((resolve, reject) => {
        server = createServer((req: IncomingMessage, res: ServerResponse) => {
          const method = req.method ?? 'GET';
          const url = req.url ?? '/';

          const csrfHeaders = applyCsrfHeaders(csrf, {
            method,
            url,
            headers: req.headers as Record<
              string,
              string | string[] | undefined
            >,
          });

          let requestBody = '';
          req.setEncoding('utf8');
          req.on('data', (chunk: string) => {
            requestBody += chunk;
          });
          req.on('end', () => {
            requests.push({ method, url, body: requestBody });
            if (!fixtures) {
              res.writeHead(503, {
                'Content-Type': 'text/plain',
                ...csrfHeaders,
              });
              res.end('Mock fixtures are not loaded');
              return;
            }
            const route = matchRoute(
              method,
              url,
              fixtures,
              locks,
              csrf.sessionId,
              requestBody,
            );
            if (route) {
              res.writeHead(route.status, {
                'Content-Type': route.contentType,
                ...csrfHeaders,
                ...route.headers,
              });
              res.end(route.body);
              return;
            }

            res.writeHead(404, {
              'Content-Type': 'text/plain',
              ...csrfHeaders,
            });
            res.end('Not Found');
          });
        });

        server.listen(0, '127.0.0.1', () => {
          const addr = server?.address();
          if (!addr || typeof addr !== 'object') {
            reject(new Error('Failed to get server address'));
            return;
          }
          resolve({ port: addr.port });
        });

        server.on('error', reject);
      });
    },

    async reset() {
      fixtures = await loadRouteFixtures();
      fixtures.strictClassMetadata = options.strictClassMetadata === true;
      locks.clear();
      requests.length = 0;
    },

    setTaskCreationMode(mode) {
      if (!fixtures) throw new Error('Mock fixtures are not loaded');
      fixtures.taskCreationMode = mode;
    },

    async stop() {
      locks.clear();
      return new Promise<void>((resolve, reject) => {
        if (!server) return resolve();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

// Re-exports for users that want to extend the mock.
export { LockRegistry } from './lock-registry';
export type { LockEntry } from './lock-registry';
export { matchRoute, loadRouteFixtures } from './routes';
export type { RouteResult, LoadedFixtures } from './routes';
