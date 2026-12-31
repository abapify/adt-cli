/**
 * ADT Proxy Server
 *
 * Proxies ADT endpoint requests to a downstream SAP system with
 * automatic JSON↔XML conversion using contract schemas.
 *
 * Architecture:
 *   Client (JSON) → Proxy → Downstream SAP (XML)
 *   Client (JSON) ← Proxy ← Downstream SAP (XML)
 *
 * The proxy uses speci's createServer to extract route definitions
 * from ADT contracts, enabling schema-aware content conversion.
 *
 * @example
 * ```typescript
 * import { createAdtProxy } from '@abapify/adt-proxy';
 *
 * const proxy = createAdtProxy({
 *   targetUrl: 'https://my-sap-system.com:8000',
 *   auth: { username: 'user', password: 'pass', client: '100' },
 * });
 *
 * const { port } = await proxy.start();
 * console.log(`Proxy running on http://localhost:${port}`);
 * ```
 */

import { createServer as httpCreateServer, type Server } from 'node:http';
import { createServer } from '@abapify/speci/rest';
import { adtContract, type AdtContract } from '@abapify/adt-contracts';
import type { RouteDefinition } from '@abapify/speci/rest';
import {
  jsonToXml,
  xmlToJson,
  isJsonContentType,
  isXmlContentType,
} from './converter';
import type { AdtProxyConfig, ProxyResult, Logger } from './types';

const DEFAULT_LOGGER: Logger = {
  debug: (_msg: string) => {
    /* noop */
  },
  info: (_msg: string) => {
    /* noop */
  },
  warn: console.warn,
  error: console.error,
};

const FORWARDABLE_REQUEST_HEADERS = [
  'accept',
  'content-type',
  'x-csrf-token',
  'x-sap-security-session',
  'x-sap-adt-sessiontype',
  'cookie',
];

const FORWARDABLE_RESPONSE_HEADERS = [
  'content-type',
  'x-csrf-token',
  'x-sap-security-session',
  'set-cookie',
  'etag',
  'location',
];

/** Default request body limit (10 MB), matching the pre-config default. */
const DEFAULT_MAX_BODY_SIZE = 10 * 1024 * 1024;

/** Value of a single forwarded/observed HTTP header. */
type HeaderValue = string | string[] | undefined;

/**
 * Minimal read side of an incoming client request (structural subset of
 * node:http IncomingMessage). Keeps the proxy decoupled from node's
 * concrete request type while naming the shape every handler relies on.
 *
 * `on` mirrors node:http's EventEmitter signature: node emits args that vary
 * by event ('data' → Buffer chunk, 'error' → Error, 'end' → none), so the
 * proxy types exactly the events readBody consumes instead of falling back
 * to `any`; node's IncomingMessage still satisfies these overloads
 * structurally.
 */
interface ProxyRequest {
  method?: string;
  url?: string;
  headers: Record<string, HeaderValue>;
  on(event: 'data', listener: (chunk: Buffer) => void): void;
  on(event: 'end', listener: () => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
}

/**
 * Minimal write side of an outgoing client response (structural subset of
 * node:http ServerResponse).
 */
interface ProxyResponse {
  writeHead(status: number, headers: Record<string, string | string[]>): void;
  end(body?: string): void;
}

/** Request line (method + URL) of an incoming client request. */
interface RequestLine {
  method: string;
  url: string;
}

function forwardHeaders(
  source: Record<string, HeaderValue>,
  target: Record<string, string | string[]>,
  keys: readonly string[],
): void {
  for (const h of keys) {
    const value = source[h];
    if (value && !target[h]) {
      target[h] = value;
    }
  }
}

function addAuthHeaders(
  headers: Record<string, string>,
  auth?: AdtProxyConfig['auth'],
): void {
  if (!auth) return;
  if (!headers.authorization) {
    const creds = Buffer.from(`${auth.username}:${auth.password}`).toString(
      'base64',
    );
    headers.authorization = `Basic ${creds}`;
  }
  if (auth.client && !headers['sap-client']) {
    headers['sap-client'] = auth.client;
  }
}

/** Inputs that decide whether an incoming JSON request body is converted to XML. */
interface RequestConversion {
  body: string;
  contentType: string | undefined;
  bodySchema?: RouteDefinition['bodySchema'];
}

function hasConvertibleRequestBody({
  body,
  bodySchema,
  contentType,
}: RequestConversion): boolean {
  return Boolean(body && bodySchema && contentType);
}

function convertRequestBody(input: RequestConversion): {
  body: string;
  converted: boolean;
} {
  if (!hasConvertibleRequestBody(input)) {
    return { body: input.body, converted: false };
  }
  const { body, contentType, bodySchema } = input;
  // hasConvertibleRequestBody guarantees both are present at this point.
  if (!isJsonContentType(contentType as string)) {
    return { body, converted: false };
  }
  return {
    body: jsonToXml(
      body,
      bodySchema as NonNullable<RouteDefinition['bodySchema']>,
    ),
    converted: true,
  };
}

/** Inputs that decide whether an XML response body is converted to JSON. */
interface ResponseConversion {
  body: string;
  contentType: string;
  status: number;
  responseSchemas: RouteDefinition['responseSchemas'];
}

function hasConvertibleResponseBody({
  body,
  contentType,
  status,
  responseSchemas,
}: ResponseConversion): boolean {
  return Boolean(
    body && isXmlContentType(contentType) && responseSchemas[status],
  );
}

function convertResponseBody(input: ResponseConversion): {
  body: string;
  converted: boolean;
} {
  if (!hasConvertibleResponseBody(input)) {
    return { body: input.body, converted: false };
  }
  const converted = xmlToJson(input.body, input.responseSchemas[input.status]);
  const wasConverted = converted !== input.body;
  return { body: converted, converted: wasConverted };
}

async function forwardRequest(params: {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}): Promise<{
  status: number;
  headers: Record<string, string | string[]>;
  body: string;
}> {
  const { method, url, headers, body, timeoutMs = 30_000 } = params;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // lgtm[js/request-forgery] -- targetUrl is operator-configured proxy destination
    const response = await fetch(url, {
      method,
      headers,
      body: body || undefined,
      signal: controller.signal,
    });

    const responseBody = await response.text();
    const responseHeaders: Record<string, string | string[]> = {};
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'set-cookie') return;
      responseHeaders[key] = value;
    });

    if (typeof response.headers.getSetCookie === 'function') {
      const setCookies = response.headers.getSetCookie();
      if (setCookies.length > 0) {
        responseHeaders['set-cookie'] = setCookies;
      }
    }

    return {
      status: response.status,
      headers: responseHeaders,
      body: responseBody,
    };
  } finally {
    clearTimeout(timer);
  }
}

function getContentType(
  headers: Record<string, HeaderValue>,
): string | undefined {
  const ct = headers['content-type'];
  return Array.isArray(ct) ? ct[0] : ct;
}

function sendResponse(res: ProxyResponse, result: ProxyResult): void {
  const responseHeaders: Record<string, string | string[]> = {
    'x-proxy': 'adt-proxy',
  };
  forwardHeaders(result.headers, responseHeaders, FORWARDABLE_RESPONSE_HEADERS);

  if (result.converted) {
    responseHeaders['content-type'] = 'application/json';
  }

  res.writeHead(result.status, responseHeaders);
  res.end(result.body);
}

async function readBody(
  req: Pick<ProxyRequest, 'on'>,
  maxSize = DEFAULT_MAX_BODY_SIZE,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxSize) {
        reject(new Error(`Request body exceeds ${maxSize} byte limit`));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', (err: Error) => reject(err));
  });
}

export function createAdtProxy(config: AdtProxyConfig) {
  const {
    targetUrl,
    auth,
    basePath = '',
    forwardUnknown = true,
    convertContent = true,
    defaultHeaders = {},
    maxBodySize = DEFAULT_MAX_BODY_SIZE,
    logger = DEFAULT_LOGGER,
  } = config;

  if (!Number.isFinite(maxBodySize) || maxBodySize <= 0) {
    throw new Error(
      `Invalid maxBodySize: ${maxBodySize} (must be a positive number of bytes)`,
    );
  }

  const contractRoutes = createServer(adtContract as AdtContract);
  let server: Server | undefined;

  function buildDownstreamHeaders(
    incomingHeaders: Record<string, HeaderValue>,
    contractHeaders?: Record<string, string>,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      ...defaultHeaders,
      ...contractHeaders,
    };
    forwardHeaders(incomingHeaders, headers, FORWARDABLE_REQUEST_HEADERS);
    addAuthHeaders(headers, auth);
    if (convertContent && !headers.accept) {
      headers.accept = 'application/json';
    }
    return headers;
  }

  function buildDownstreamUrl(url: string): string {
    const relativePath =
      basePath && url.startsWith(basePath)
        ? url.slice(basePath.length) || '/'
        : url;
    return `${targetUrl}${relativePath}`;
  }

  async function handleMatchedRoute(
    params: RequestLine & {
      requestBody: string;
      incomingHeaders: Record<string, HeaderValue>;
      route: RouteDefinition;
    },
  ): Promise<ProxyResult> {
    const { method, url, requestBody, incomingHeaders, route } = params;
    logger.info(`Matched route: ${route.method} ${route.pathTemplate}`);

    const reqContentType = getContentType(incomingHeaders);
    const { body: downstreamBody, converted: reqConverted } =
      convertRequestBody({
        body: requestBody,
        contentType: reqContentType,
        bodySchema: route.bodySchema,
      });

    const downstreamHeaders = buildDownstreamHeaders(
      incomingHeaders,
      route.requestHeaders,
    );
    if (reqConverted) {
      downstreamHeaders['content-type'] = 'application/xml';
    }

    const response = await forwardRequest({
      method,
      url: buildDownstreamUrl(url),
      headers: downstreamHeaders,
      body: downstreamBody,
    });

    const respContentType = Array.isArray(response.headers['content-type'])
      ? response.headers['content-type'][0]
      : response.headers['content-type'] || '';
    const { body: responseBody, converted: respConverted } =
      convertResponseBody({
        body: response.body,
        contentType: respContentType,
        status: response.status,
        responseSchemas: route.responseSchemas,
      });

    return {
      status: response.status,
      headers: response.headers,
      body: responseBody,
      converted: respConverted,
    };
  }

  async function handleForwardedRequest(
    params: RequestLine & {
      requestBody: string;
      incomingHeaders: Record<string, HeaderValue>;
    },
  ): Promise<ProxyResult> {
    const { method, url, requestBody, incomingHeaders } = params;
    logger.debug(`No route match for ${method} ${url} - forwarding as-is`);

    const downstreamHeaders = buildDownstreamHeaders(incomingHeaders);
    const response = await forwardRequest({
      method,
      url: buildDownstreamUrl(url),
      headers: downstreamHeaders,
      body: requestBody,
    });

    return {
      status: response.status,
      headers: response.headers,
      body: response.body,
      converted: false,
    };
  }

  function sendNotFound(res: ProxyResponse, request: RequestLine): void {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'Not Found',
        message: `No contract route matched for ${request.method} ${request.url}`,
        availableRoutes: contractRoutes.routes.map((r) => ({
          method: r.method,
          path: r.pathTemplate,
        })),
      }),
    );
  }

  async function handleRequest(
    req: ProxyRequest,
    res: ProxyResponse,
  ): Promise<void> {
    const method = req.method || 'GET';
    const url = req.url || '/';
    logger.info(`${method} ${url}`);

    const requestBody = await readBody(req, maxBodySize);
    const match = contractRoutes.match(method, url, basePath);

    if (match && convertContent) {
      const result = await handleMatchedRoute({
        method,
        url,
        requestBody,
        incomingHeaders: req.headers,
        route: match.route,
      });
      sendResponse(res, result);
      return;
    }

    if (match) {
      const downstreamHeaders = buildDownstreamHeaders(
        req.headers,
        match.route.requestHeaders,
      );
      const response = await forwardRequest({
        method,
        url: buildDownstreamUrl(url),
        headers: downstreamHeaders,
        body: requestBody,
      });
      sendResponse(res, {
        status: response.status,
        headers: response.headers,
        body: response.body,
        converted: false,
      });
      return;
    }

    if (forwardUnknown) {
      const result = await handleForwardedRequest({
        method,
        url,
        requestBody,
        incomingHeaders: req.headers,
      });
      sendResponse(res, result);
      return;
    }

    sendNotFound(res, { method, url });
  }

  return {
    get routes() {
      return contractRoutes.routes;
    },
    match: contractRoutes.match,

    async start(): Promise<{ port: number }> {
      return new Promise((resolve, reject) => {
        server = httpCreateServer((req, res) => {
          handleRequest(req, res).catch((err) => {
            logger.error('Request handling error', { error: err.message });
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                error: 'Internal Server Error',
                message: err.message,
              }),
            );
          });
        });

        server.on('error', reject);

        server.listen(config.port || 0, config.host || '127.0.0.1', () => {
          const addr = server?.address();
          if (!addr || typeof addr !== 'object') {
            reject(new Error('Failed to get server address'));
            return;
          }
          logger.info(
            `ADT proxy listening on http://${config.host || '127.0.0.1'}:${addr.port}`,
          );
          logger.info(`Proxying to ${targetUrl}`);
          resolve({ port: addr.port });
        });
      });
    },

    async stop(): Promise<void> {
      return new Promise((resolve, reject) => {
        if (!server) return resolve();
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

export { createServer } from '@abapify/speci/rest';
export type { AdtProxyConfig, ProxyResult, Logger } from './types';
export {
  jsonToXml,
  xmlToJson,
  detectContentType,
  isJsonContentType,
  isXmlContentType,
} from './converter';
