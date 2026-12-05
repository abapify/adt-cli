/**
 * CLI-level service-key login dispatch coverage.
 *
 * Drives the compiled CLI as a subprocess with an isolated HOME and a local
 * mock XSUAA server. The test follows the printed OAuth authorization URL
 * like a browser would, so it exercises the real command wiring rather than
 * mocking commander or AuthManager internals.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const thisDir = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = resolve(thisDir, '..');
const CLI_BIN = join(PACKAGE_ROOT, 'dist', 'bin', 'adt.mjs');
const LOGIN_TIMEOUT_MS = 20_000;

interface TokenRequest {
  clientid: string;
  grantType: string;
}

interface MockUaa {
  url: string;
  tokenRequests: TokenRequest[];
  close: () => Promise<void>;
}

function readBody(req: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function startMockUaa(): Promise<MockUaa> {
  const tokenRequests: TokenRequest[] = [];

  const server: Server = createServer((req, res) => {
    void (async () => {
      const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

      if (requestUrl.pathname === '/oauth/authorize') {
        const redirectUri = requestUrl.searchParams.get('redirect_uri');
        const state = requestUrl.searchParams.get('state');
        if (!redirectUri || !state) {
          res.writeHead(400).end('missing redirect_uri or state');
          return;
        }

        const callback = new URL(redirectUri);
        const isLoopbackCallback =
          callback.protocol === 'http:' &&
          ['127.0.0.1', 'localhost'].includes(callback.hostname) &&
          callback.pathname === '/callback';
        if (!isLoopbackCallback) {
          res.writeHead(400).end('unexpected redirect_uri');
          return;
        }

        callback.searchParams.set('code', 'mock-auth-code');
        callback.searchParams.set('state', state);
        // nosemgrep — test-only mock OAuth server; redirect target is
        // restricted to a loopback CLI callback immediately above.
        res.writeHead(302, { location: callback.toString() });
        res.end();
        return;
      }

      if (requestUrl.pathname === '/oauth/token' && req.method === 'POST') {
        const body = new URLSearchParams(await readBody(req));
        const auth = req.headers.authorization ?? '';
        const encoded = auth.replace(/^Basic\s+/i, '');
        const [clientid = ''] = Buffer.from(encoded, 'base64')
          .toString('utf8')
          .split(':');

        tokenRequests.push({
          clientid,
          grantType: body.get('grant_type') ?? '',
        });

        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: `token-for-${clientid}`,
            token_type: 'bearer',
            expires_in: 3600,
          }),
        );
        return;
      }

      res.writeHead(404).end('not found');
    })().catch((error) => {
      res.writeHead(500).end(String(error));
    });
  });

  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolvePromise());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Mock UAA server did not expose a TCP port');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    tokenRequests,
    close: () =>
      new Promise<void>((resolvePromise, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolvePromise()));
      }),
  };
}

function serviceKey(uaaUrl: string, clientid: string, systemid = 'DEV') {
  return {
    uaa: {
      clientid,
      clientsecret: `${clientid}-secret`,
      url: uaaUrl,
    },
    url: 'https://abap.example.com',
    systemid,
  };
}

interface LoginRun {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

async function runCliLogin(options: {
  argv: string[];
  cwd: string;
  home: string;
  env?: Record<string, string>;
  completeAuthUrl: (url: string) => Promise<void>;
}): Promise<LoginRun> {
  const childEnv: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    ...options.env,
    // Keep subprocess isolation and xdg-open deterministic regardless of
    // caller-provided environment entries. The test itself follows the
    // printed OAuth URL instead of launching the desktop browser.
    HOME: options.home,
    USERPROFILE: options.home,
    ADT_CLI_MODE: 'true',
    XDG_CURRENT_DESKTOP: 'X-Generic',
    DISPLAY: '',
    BROWSER: 'true',
  };
  if (process.env.TMPDIR) {
    childEnv.TMPDIR = process.env.TMPDIR;
  }

  return await new Promise<LoginRun>((resolvePromise, reject) => {
    const child: ChildProcess = spawn(
      process.execPath,
      [CLI_BIN, ...options.argv],
      {
        cwd: options.cwd,
        env: childEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    let stdout = '';
    let stderr = '';
    let browserStarted = false;
    let browserError: Error | undefined;

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      const match = /https?:\/\/\S+\/oauth\/authorize\S*/.exec(stdout);
      if (match && !browserStarted) {
        browserStarted = true;
        options.completeAuthUrl(match[0]).catch((error: unknown) => {
          browserError =
            error instanceof Error ? error : new Error(String(error));
          child.kill('SIGKILL');
        });
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    const killer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(
        new Error(
          `CLI login timed out.\nstdout:\n${stdout}\nstderr:\n${stderr}`,
        ),
      );
    }, LOGIN_TIMEOUT_MS);

    child.on('error', (error) => {
      clearTimeout(killer);
      reject(error);
    });

    child.on('close', (code) => {
      clearTimeout(killer);
      if (browserError) {
        reject(browserError);
        return;
      }
      resolvePromise({ stdout, stderr, exitCode: code });
    });
  });
}

async function completeBrowserFlow(url: string): Promise<void> {
  const response = await fetch(url);
  await response.text();
  if (!response.ok) {
    throw new Error(`Browser flow failed with HTTP ${response.status}`);
  }
}

describe('adt auth login service-key dispatch', () => {
  let cwd: string;
  let home: string;
  let uaa: MockUaa;

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'adt-login-cwd-'));
    home = await mkdtemp(join(tmpdir(), 'adt-login-home-'));
    uaa = await startMockUaa();
  });

  afterEach(async () => {
    await uaa.close();
    await rm(cwd, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  });

  it(
    'uses explicit --service-key before environment service-key input',
    async () => {
      const explicit = serviceKey(uaa.url, 'explicit-client');
      const environment = serviceKey(uaa.url, 'environment-client');
      await writeFile(
        join(cwd, 'service-key.json'),
        JSON.stringify(explicit),
        'utf8',
      );

      const result = await runCliLogin({
        argv: ['auth', 'login', '--service-key', 'service-key.json'],
        cwd,
        home,
        env: { ADT_SERVICE_KEY: JSON.stringify(environment) },
        completeAuthUrl: completeBrowserFlow,
      });

      expect(result.exitCode).toBe(0);
      expect(uaa.tokenRequests).toEqual([
        { clientid: 'explicit-client', grantType: 'authorization_code' },
      ]);
      expect(result.stdout).toContain('Successfully logged in');
    },
    LOGIN_TIMEOUT_MS + 5_000,
  );

  it(
    'uses ADT_SERVICE_KEY when no explicit service-key flag is present',
    async () => {
      const environment = serviceKey(uaa.url, 'environment-client');

      const result = await runCliLogin({
        argv: ['auth', 'login'],
        cwd,
        home,
        env: { ADT_SERVICE_KEY: JSON.stringify(environment) },
        completeAuthUrl: completeBrowserFlow,
      });

      expect(result.exitCode).toBe(0);
      expect(uaa.tokenRequests).toEqual([
        { clientid: 'environment-client', grantType: 'authorization_code' },
      ]);
      expect(existsSync(join(home, '.adt', 'sessions', 'DEV.json'))).toBe(true);
    },
    LOGIN_TIMEOUT_MS + 5_000,
  );

  it(
    'uses explicit --sid as the system id for environment service-key login',
    async () => {
      const environment = serviceKey(uaa.url, 'environment-client', 'DEV');

      const result = await runCliLogin({
        argv: ['--sid', 'QAS', 'auth', 'login'],
        cwd,
        home,
        env: { ADT_SERVICE_KEY: JSON.stringify(environment) },
        completeAuthUrl: completeBrowserFlow,
      });

      expect(result.exitCode).toBe(0);
      expect(uaa.tokenRequests).toEqual([
        { clientid: 'environment-client', grantType: 'authorization_code' },
      ]);
      expect(existsSync(join(home, '.adt', 'sessions', 'QAS.json'))).toBe(true);
      expect(existsSync(join(home, '.adt', 'sessions', 'DEV.json'))).toBe(
        false,
      );
    },
    LOGIN_TIMEOUT_MS + 5_000,
  );
});
