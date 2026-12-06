import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { spawn } from 'node:child_process';
import { parse as parseUrl } from 'node:url';
import type { AuthPlugin, AuthPluginOptions, CookieAuthResult } from '../types';
import {
  ServiceKeyParser,
  type BTPServiceKey,
  type ServiceKeyPluginOptions,
} from '../types/service-key';
import {
  generateCodeVerifier,
  generateCodeChallenge,
  generateState,
} from '../utils/pkce';

const DEFAULT_PORT = 3000;
const DEFAULT_REDIRECT_PATH = '/callback';
const DEFAULT_TIMEOUT_MS = 300_000; // 5 minutes
const MAX_PORT_RETRIES = 5; // Try up to 5 consecutive ports on EADDRINUSE

/**
 * Copy text to system clipboard (best-effort, never throws).
 * Tries platform-appropriate commands: pbcopy (macOS), clip.exe (WSL), xclip/xsel (Linux).
 */
async function copyToClipboard(text: string): Promise<void> {
  let candidates: string[][];
  if (process.platform === 'darwin') {
    candidates = [['pbcopy']];
  } else if (process.platform === 'win32') {
    candidates = [['clip']];
  } else {
    candidates = [
      ['clip.exe'],
      ['xclip', '-selection', 'clipboard'],
      ['xsel', '--clipboard'],
    ];
  }

  for (const [cmd, ...args] of candidates) {
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(cmd, args, {
          stdio: ['pipe', 'ignore', 'ignore'],
        });
        child.on('error', reject);
        child.on('close', (code) =>
          code === 0
            ? resolve()
            : reject(new Error(`${cmd} exited with code ${code}`)),
        );
        child.stdin.on('error', () => {
          // copyToClipboard is best-effort: a clipboard consumer dying
          // mid-write surfaces as EPIPE on the pipe — swallow it so the
          // login flow keeps running; the close handler rejects instead.
          child.stdin.destroy();
        });
        child.stdin.write(text);
        child.stdin.end();
      });
      return;
    } catch {
      continue;
    }
  }
  throw new Error('No clipboard utility available');
}

interface OAuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  scope?: string;
  refresh_token?: string;
}

/**
 * Exchange an authorization code for tokens using the PKCE flow.
 */
async function exchangeCodeForToken(
  serviceKey: BTPServiceKey,
  code: string,
  codeVerifier: string,
  redirectUri: string,
): Promise<OAuthTokenResponse> {
  const { clientid, clientsecret, url: uaaUrl } = serviceKey.uaa;
  const credentials = Buffer.from(`${clientid}:${clientsecret}`).toString(
    'base64',
  );

  const response = await fetch(`${uaaUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token exchange failed (${response.status}): ${text}`);
  }

  const data = (await response.json()) as OAuthTokenResponse;

  if (!data.access_token) {
    throw new Error('Token response missing access_token');
  }

  return data;
}

/**
 * Resolve the host the OAuth callback server binds to from the redirect URI.
 *
 * `server.listen(port)` without a host binds the IPv6 wildcard `::`, which on
 * some systems (e.g. WSL2 kernels without IPv4-mapped dual-stack accepts)
 * never accepts connections addressed to `127.0.0.1` — the address
 * `localhost` resolves to there, so the printed callback URL could never be
 * reached. Binding a concrete loopback address keeps the callback reachable
 * on exactly the interface loopback clients dial, and a wildcard bind is
 * never used: the OAuth callback only ever needs to arrive on this host.
 */
function resolveCallbackBindHost(resolvedRedirectUri: string): string {
  let hostname: string;
  try {
    hostname = new URL(resolvedRedirectUri).hostname;
  } catch {
    return '127.0.0.1';
  }
  // WHATWG URL serializes IPv6 hostnames WITH brackets (verified on Node
  // v26: new URL('http://[::1]:1/').hostname === '[::1]'); the unbracketed
  // form is not a parseable URL host and lands in the catch above.
  if (hostname === '[::1]') {
    return '::1';
  }
  return '127.0.0.1';
}

/** Derive the pathname the callback server must answer on. */
function resolveCallbackPath(resolvedRedirectUri: string): string {
  try {
    const pathname = new URL(resolvedRedirectUri).pathname;
    return pathname && pathname.length > 0 ? pathname : '/';
  } catch {
    return DEFAULT_REDIRECT_PATH;
  }
}

/** Escape untrusted text before embedding it into the HTML result page. */
function escapeHtml(text: string): string {
  return text.replaceAll(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

interface CallbackContext {
  callbackPath: string;
  codeVerifier: string;
  resolvedRedirectUri: string;
  server: Server;
  serviceKey: BTPServiceKey;
  state: string;
  timeout: NodeJS.Timeout;
  reject: (error: unknown) => void;
  resolve: (tokenData: OAuthTokenResponse) => void;
}

/** Answer one OAuth callback request and complete (or fail) the flow. */
async function handleCallbackRequest(
  req: IncomingMessage,
  res: ServerResponse,
  context: CallbackContext,
): Promise<void> {
  try {
    const url = parseUrl(req.url || '', true);

    if (url.pathname !== context.callbackPath) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
      return;
    }

    const { code, state: returnedState, error, error_description } = url.query;

    if (error) {
      const errorSuffix = error_description ? ` - ${error_description}` : '';
      throw new Error(`OAuth error: ${error}${errorSuffix}`);
    }

    if (returnedState !== context.state) {
      throw new Error('State mismatch - possible CSRF attack');
    }

    if (!code) {
      throw new Error('No authorization code received');
    }

    const tokenData = await exchangeCodeForToken(
      context.serviceKey,
      code as string,
      context.codeVerifier,
      context.resolvedRedirectUri,
    );

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      '<html><body style="font-family:Arial;text-align:center;padding:50px">' +
        '<h2>Authentication successful!</h2>' +
        '<p>You can close this window and return to the terminal.</p>' +
        '<script>setTimeout(()=>window.close(),2000)</script>' +
        '</body></html>',
    );

    clearTimeout(context.timeout);
    setTimeout(() => {
      context.server.close();
      context.resolve(tokenData);
    }, 500);
  } catch (err) {
    // Escape error message before embedding into HTML response to prevent
    // reflected XSS / XSS-through-exception. The error message may contain
    // data derived from the (attacker-controllable) OAuth callback URL
    // (e.g. error_description) and must never be treated as trusted.
    const rawMessage = err instanceof Error ? err.message : String(err);
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      '<html><body style="font-family:Arial;text-align:center;padding:50px">' +
        `<h2>Authentication failed</h2><p>${escapeHtml(rawMessage)}</p>` +
        '</body></html>',
    );

    clearTimeout(context.timeout);
    context.server.close(() => context.reject(err));
  }
}

/**
 * Run the OAuth PKCE authorization code flow:
 * 1. Start local callback server
 * 2. Build XSUAA authorize URL with PKCE
 * 3. Open browser for user login
 * 4. Receive auth code via redirect
 * 5. Exchange code for user token
 */
async function performPkceFlow(
  serviceKey: BTPServiceKey,
  openBrowser: (url: string) => Promise<void>,
  port: number,
  timeoutMs: number,
  redirectUri?: string,
): Promise<OAuthTokenResponse> {
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);
  const state = generateState();

  // XSUAA's UaaUrlUtils allowlists loopback redirects by literal hostname, so
  // the default redirect must stay `http://localhost:<port>/callback`; the
  // callback server binds the concrete loopback address clients resolve that
  // hostname to (see resolveCallbackBindHost).
  const resolvedRedirectUri =
    redirectUri ?? `http://localhost:${port}${DEFAULT_REDIRECT_PATH}`;
  const callbackPath = resolveCallbackPath(resolvedRedirectUri);

  // Build XSUAA authorize URL
  const authUrl = new URL(`${serviceKey.uaa.url}/oauth/authorize`);
  authUrl.searchParams.set('client_id', serviceKey.uaa.clientid);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('redirect_uri', resolvedRedirectUri);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('scope', 'openid');

  return new Promise<OAuthTokenResponse>((resolve, reject) => {
    // eslint-disable-next-line prefer-const -- server must be declared before timeout but assigned after
    let server: Server;

    const timeout = setTimeout(() => {
      server?.close();
      reject(new Error('Authentication timed out'));
    }, timeoutMs);

    server = createServer((req, res) => {
      void handleCallbackRequest(req, res, {
        callbackPath,
        codeVerifier,
        resolvedRedirectUri,
        server,
        serviceKey,
        state,
        timeout,
        reject,
        resolve,
      });
    });

    server.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    server.listen(
      { port, host: resolveCallbackBindHost(resolvedRedirectUri) },
      () => {
        openBrowser(authUrl.toString()).catch((err) => {
          clearTimeout(timeout);
          server.close();
          reject(
            new Error('Could not open browser for authentication', {
              cause: err,
            }),
          );
        });
      },
    );
  });
}

/**
 * Resolve the browser opener: use the provided callback, or dynamically
 * import the `open` package. Throws when neither is available.
 */
async function resolveBrowserOpener(
  openBrowser: ((url: string) => Promise<void>) | undefined,
): Promise<(url: string) => Promise<void>> {
  if (openBrowser) {
    return openBrowser;
  }
  try {
    const openModule = await import('open');
    const openFn = openModule.default;
    return async (url: string) => {
      await openFn(url);
    };
  } catch {
    throw new Error(
      'No openBrowser callback provided and "open" package not available. ' +
        'Install "open" or pass an openBrowser function in plugin options.',
    );
  }
}

/**
 * Classify a failed PKCE attempt. EADDRINUSE is retried on the next port;
 * when an explicit redirectUri is set, retrying on a different port is
 * pointless because the OAuth callback will still go to the original port
 * encoded in the redirect URI — so that combination is fatal. Everything
 * else is rethrown unchanged.
 */
function classifyAttemptError(
  err: unknown,
  port: number,
  hasExplicitRedirect: boolean,
  log: (msg: string) => void,
): void {
  const isAddrInUse =
    err instanceof Error &&
    'code' in err &&
    (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
  if (!isAddrInUse) {
    throw err; // Non-port error — rethrow immediately
  }
  if (hasExplicitRedirect) {
    throw new Error(
      `Port ${port} is in use and redirectUri is explicitly set — cannot retry on a different port`,
      { cause: err },
    );
  }
  log(`⚠️  Port ${port} in use, trying ${port + 1}...`);
}

const authPlugin: AuthPlugin = {
  async authenticate(options: AuthPluginOptions): Promise<CookieAuthResult> {
    const { serviceKey, openBrowser, callbackPort, timeoutMs, redirectUri } =
      options as ServiceKeyPluginOptions;

    if (!serviceKey) {
      throw new Error('service-key plugin requires a serviceKey option');
    }

    const parsed = ServiceKeyParser.parse(serviceKey);

    // Resolve openBrowser: use provided callback, or dynamically import 'open'
    const browserOpener = await resolveBrowserOpener(openBrowser);

    const startPort =
      typeof callbackPort === 'number' ? callbackPort : DEFAULT_PORT;
    const timeout =
      typeof timeoutMs === 'number' ? timeoutMs : DEFAULT_TIMEOUT_MS;

    // Extract log from options (passed by AuthManager during refresh, or by CLI)
    const log = (options as { log?: (msg: string) => void }).log ?? console.log;

    // Wrap browser opener: always print the URL and try clipboard copy before opening
    const wrappedBrowserOpener = async (url: string) => {
      log(`🔗 Open this URL to authenticate:\n   ${url}`);

      try {
        await copyToClipboard(url);
        log('📋 URL copied to clipboard');
      } catch {
        // Clipboard not available — URL is already printed above
      }

      await browserOpener(url);
    };

    // Try ports starting from startPort, retrying on EADDRINUSE
    const hasExplicitRedirect = typeof redirectUri === 'string';
    let lastError: Error | undefined;

    for (let attempt = 0; attempt < MAX_PORT_RETRIES; attempt++) {
      const port = startPort + attempt;
      // When redirectUri is explicitly set, use it as-is (don't rewrite for new port)
      const effectiveRedirectUri = hasExplicitRedirect
        ? redirectUri
        : undefined;

      try {
        const tokenData = await performPkceFlow(
          parsed,
          wrappedBrowserOpener,
          port,
          timeout,
          effectiveRedirectUri,
        );

        const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);

        return {
          method: 'cookie',
          credentials: {
            cookies: `Authorization: Bearer ${tokenData.access_token}`,
            expiresAt,
          },
        };
      } catch (err) {
        classifyAttemptError(err, port, hasExplicitRedirect, log);
        lastError = err instanceof Error ? err : new Error(String(err));
        continue;
      }
    }

    throw new Error(
      `All ports ${startPort}-${startPort + MAX_PORT_RETRIES - 1} are in use. ` +
        `Free a port or set callbackPort in plugin options.`,
      { cause: lastError },
    );
  },
};

export default authPlugin;
