/**
 * Regression tests for operator-configured TLS file paths.
 *
 * The paths are trusted local startup configuration, not requester-controlled
 * input. These tests use temporary copies of the repository's synthetic
 * self-signed test material only.
 */
import assert from 'node:assert/strict';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { afterEach, describe, it } from 'vitest';
import {
  startHttpServer,
  type HttpServerOptions,
  type RunningHttpServer,
} from '../src/lib/http/server.js';
import {
  getTestTlsMaterial,
  tlsFetch,
  type TestTlsMaterial,
} from './_tls-fixtures.js';
import { WRITE_ENABLED_TEST_POLICY } from './write-policy.js';

const tempDirs: string[] = [];

interface TlsFilePair {
  directory: string;
  certPath: string;
  keyPath: string;
  material: TestTlsMaterial;
}

async function makeTempDir(rootDirectory = tmpdir()): Promise<string> {
  const directory = await mkdtemp(
    path.join(rootDirectory, 'adt-mcp-tls-paths-'),
  );
  tempDirs.push(directory);
  return directory;
}

async function writeTlsFilePair(
  rootDirectory = tmpdir(),
): Promise<TlsFilePair> {
  const directory = await makeTempDir(rootDirectory);
  const material = getTestTlsMaterial();
  const certPath = path.join(directory, 'cert.pem');
  const keyPath = path.join(directory, 'key.pem');
  await Promise.all([
    writeFile(certPath, material.cert, { encoding: 'utf8', mode: 0o600 }),
    writeFile(keyPath, material.key, { encoding: 'utf8', mode: 0o600 }),
  ]);
  return { directory, certPath, keyPath, material };
}

afterEach(async () => {
  await Promise.all(
    tempDirs
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function serverOptions(overrides: HttpServerOptions): HttpServerOptions {
  return {
    port: 0,
    host: '127.0.0.1',
    multiSystem: { systems: {}, resolve: () => undefined },
    log: () => undefined,
    writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
    toolSurface: 'full',
    ...overrides,
  };
}

async function assertHealthy(server: RunningHttpServer): Promise<void> {
  const response = await tlsFetch(`https://127.0.0.1:${server.port}/healthz`);
  assert.strictEqual(response.status, 200);
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail('expected startup to reject');
}

async function occupyPort(): Promise<{
  port: number;
  close: () => Promise<void>;
}> {
  const blocker = net.createServer();
  await new Promise<void>((resolve, reject) => {
    blocker.once('error', reject);
    blocker.listen(0, '127.0.0.1', () => {
      blocker.removeListener('error', reject);
      resolve();
    });
  });
  const address = blocker.address();
  assert.ok(address && typeof address === 'object');
  return {
    port: address.port,
    close: async () => {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    },
  };
}

describe('adt-mcp HTTPS trusted operator TLS paths', () => {
  it('starts successfully with absolute certificate and key paths', async () => {
    const pair = await writeTlsFilePair();
    assert.ok(path.isAbsolute(pair.certPath));
    assert.ok(path.isAbsolute(pair.keyPath));

    const server = await startHttpServer(
      serverOptions({ tlsCert: pair.certPath, tlsKey: pair.keyPath }),
    );
    try {
      await assertHealthy(server);
    } finally {
      await server.close();
    }
  });

  it('starts successfully with deliberate parent-relative certificate and key paths', async () => {
    // Create the pair beside the process working directory so the relative
    // path is parent-relative even on platforms where the OS temp directory
    // is on a different drive or volume.
    const pair = await writeTlsFilePair(path.dirname(process.cwd()));
    const relativeCertPath = path.relative(process.cwd(), pair.certPath);
    const relativeKeyPath = path.relative(process.cwd(), pair.keyPath);
    const hasParentSegment = (value: string) =>
      value.split(/[\\/]+/u).includes('..');
    assert.ok(
      hasParentSegment(relativeCertPath),
      `test setup must produce a parent-relative cert path, got ${relativeCertPath}`,
    );
    assert.ok(
      hasParentSegment(relativeKeyPath),
      `test setup must produce a parent-relative key path, got ${relativeKeyPath}`,
    );

    const server = await startHttpServer(
      serverOptions({ tlsCert: relativeCertPath, tlsKey: relativeKeyPath }),
    );
    try {
      await assertHealthy(server);
    } finally {
      await server.close();
    }
  });

  it('rejects a missing configured file before listener allocation', async () => {
    const directory = await makeTempDir();
    const blocker = await occupyPort();
    try {
      const error = await rejectionOf(
        startHttpServer(
          serverOptions({
            port: blocker.port,
            tlsCert: path.join(directory, 'missing-cert.pem'),
            tlsKey: path.join(directory, 'missing-key.pem'),
          }),
        ),
      );
      assert.ok(error instanceof Error);
      assert.match(error.message, /ENOENT/u);
      assert.doesNotMatch(error.message, /EADDRINUSE/u);
    } finally {
      await blocker.close();
    }
  });

  it('rejects an unreadable configured path before listener allocation', async () => {
    const pair = await writeTlsFilePair();
    const blocker = await occupyPort();
    try {
      const error = await rejectionOf(
        startHttpServer(
          serverOptions({
            port: blocker.port,
            // A directory is an existing but unreadable certificate file path.
            tlsCert: pair.directory,
            tlsKey: pair.keyPath,
          }),
        ),
      );
      assert.ok(error instanceof Error);
      assert.match(error.message, /EISDIR|EPERM|EACCES/u);
      assert.doesNotMatch(error.message, /EADDRINUSE/u);
    } finally {
      await blocker.close();
    }
  });

  it('rejects malformed certificate or key material before listener allocation', async () => {
    for (const malformedPart of ['cert', 'key'] as const) {
      const pair = await writeTlsFilePair();
      await writeFile(
        malformedPart === 'cert' ? pair.certPath : pair.keyPath,
        'not pem material',
        'utf8',
      );
      const blocker = await occupyPort();
      try {
        const error = await rejectionOf(
          startHttpServer(
            serverOptions({
              port: blocker.port,
              tlsCert: pair.certPath,
              tlsKey: pair.keyPath,
            }),
          ),
        );
        assert.ok(error instanceof Error);
        assert.match(
          error.message,
          /TLS (certificate|private key) is not valid PEM/u,
        );
        assert.doesNotMatch(error.message, /EADDRINUSE/u);
      } finally {
        await blocker.close();
      }
    }
  });

  it('keeps explicit inline cert/key content precedence over unusable paths', async () => {
    const pair = await writeTlsFilePair();
    const server = await startHttpServer(
      serverOptions({
        tlsCert: path.join(pair.directory, 'missing-cert.pem'),
        tlsKey: path.join(pair.directory, 'missing-key.pem'),
        tlsCertContent: pair.material.cert,
        tlsKeyContent: pair.material.key,
      }),
    );
    try {
      await assertHealthy(server);
    } finally {
      await server.close();
    }
  });

  it('keeps independent inline/path precedence when material is mixed', async () => {
    const pair = await writeTlsFilePair();
    const server = await startHttpServer(
      serverOptions({
        tlsCert: path.join(pair.directory, 'missing-cert.pem'),
        tlsCertContent: pair.material.cert,
        tlsKey: pair.keyPath,
      }),
    );
    try {
      await assertHealthy(server);
    } finally {
      await server.close();
    }
  });
});
