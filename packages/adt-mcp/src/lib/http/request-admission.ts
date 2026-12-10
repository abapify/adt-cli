/**
 * Bounded uncompressed JSON request admission for the MCP Streamable HTTP
 * transport. Kept separate from the session/routing pipeline so byte counting,
 * configuration validation, and deterministic admission errors have one small
 * ownership boundary.
 */
import http from 'node:http';
import { Buffer } from 'node:buffer';

export const DEFAULT_MAX_REQUEST_BODY_BYTES = 100 * 1024;
export const MAX_REQUEST_BODY_BYTES_CEILING = 16 * 1024 * 1024;

export interface MaxRequestBodyBytesConfigInput {
  /** Embedded-programmatic server option; highest precedence. */
  serverOption?: number;
  /** Raw CLI flag value; wins over the environment when present. */
  cliValue?: string;
  /** Environment value; used only when neither higher-precedence value exists. */
  envValue?: string;
}

function parseMaxRequestBodyBytes(
  value: number | string,
  source: string,
): number {
  let bytes: number;
  if (typeof value === 'number') {
    bytes = value;
  } else {
    if (!/^\d+$/u.test(value)) {
      throw new Error(
        `Invalid MCP maximum request body size from ${source}: expected a positive base-10 integer no greater than ${MAX_REQUEST_BODY_BYTES_CEILING} bytes`,
      );
    }
    bytes = Number(value);
  }
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 1 ||
    bytes > MAX_REQUEST_BODY_BYTES_CEILING
  ) {
    throw new Error(
      `Invalid MCP maximum request body size from ${source}: expected a positive safe integer no greater than ${MAX_REQUEST_BODY_BYTES_CEILING} bytes`,
    );
  }
  return bytes;
}

/**
 * Resolve the uncompressed MCP JSON body admission cap using the explicit
 * precedence chain server option > CLI flag > environment > default.
 */
export function resolveMaxRequestBodyBytes(
  input: MaxRequestBodyBytesConfigInput = {},
): number {
  if (input.serverOption !== undefined) {
    return parseMaxRequestBodyBytes(
      input.serverOption,
      'explicit server option',
    );
  }
  if (input.cliValue !== undefined) {
    return parseMaxRequestBodyBytes(input.cliValue, 'CLI flag');
  }
  if (input.envValue !== undefined) {
    return parseMaxRequestBodyBytes(
      input.envValue,
      'MCP_MAX_REQUEST_BODY_BYTES',
    );
  }
  return DEFAULT_MAX_REQUEST_BODY_BYTES;
}

export class RequestBodyTooLargeError extends Error {
  readonly limitBytes: number;

  constructor(limitBytes: number) {
    super(
      `Request body exceeds maximum uncompressed size of ${limitBytes} bytes`,
    );
    this.name = 'RequestBodyTooLargeError';
    this.limitBytes = limitBytes;
  }
}

function declaredContentLength(req: http.IncomingMessage): number | undefined {
  const raw = req.headers['content-length'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined) return undefined;
  if (!/^\d+$/u.test(value)) return undefined;
  return Number(value);
}

export async function readJsonBody(
  req: http.IncomingMessage,
  limitBytes: number,
): Promise<unknown> {
  const declaredLength = declaredContentLength(req);
  if (declaredLength !== undefined && declaredLength > limitBytes) {
    throw new RequestBodyTooLargeError(limitBytes);
  }

  return await new Promise((resolve, reject) => {
    let total = 0;
    let settled = false;
    const chunks: Buffer[] = [];

    const cleanup = (): void => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
    };
    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const succeed = (value: unknown): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const onData = (chunk: Buffer): void => {
      total += chunk.length;
      if (total > limitBytes) {
        fail(new RequestBodyTooLargeError(limitBytes));
        // Do not retain any further chunks. The over-limit request is rejected
        // immediately below with a deterministic 413, and early-admission
        // connection-close semantics prevent the unread remainder from
        // occupying a keep-alive connection.
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = (): void => {
      if (chunks.length === 0) {
        succeed(undefined);
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        succeed(raw.length === 0 ? undefined : JSON.parse(raw));
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)));
      }
    };
    const onError = (err: Error): void => {
      fail(err);
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
  });
}

export function hasOnlyIdentityContentEncoding(
  req: http.IncomingMessage,
): boolean {
  const raw = req.headers['content-encoding'];
  if (raw === undefined) return true;
  const values = Array.isArray(raw) ? raw : [raw];
  const encodings = values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length > 0);
  return encodings.every((v) => v === 'identity');
}

/**
 * Shared write path for early admission rejections (413/415) whose request
 * body may be unread or only partially consumed. These responses MUST NOT
 * leave a paused, ambiguous keep-alive upload behind: the client may never
 * terminate the body, and the server cannot know where the next request on
 * the connection would start. The response therefore carries an explicit
 * `Connection: close` header and the socket is closed once the response is
 * flushed. Node's HTTP server honours the close header by terminating the
 * socket after the response even when the request body is incomplete (this
 * is covered by raw-socket regression tests); the explicit socket end is a
 * deterministic belt-and-braces for the same contract.
 *
 * This semantics applies ONLY to early admission rejections. Errors raised
 * after the body was fully consumed (e.g. in-cap JSON parse errors) keep
 * normal keep-alive semantics and must not go through this path.
 */
export function writeEarlyAdmissionRejection(
  res: http.ServerResponse,
  status: number,
  extraHeaders: Record<string, string>,
  payload: string,
): void {
  if (res.headersSent) {
    try {
      res.end();
    } catch {
      // ignore
    }
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'application/json',
    Connection: 'close',
    ...extraHeaders,
  });
  res.end(payload);
  const socket = res.socket;
  if (socket && !socket.destroyed) {
    const closeSocket = (): void => {
      if (!socket.destroyed) {
        // The response bytes are already flushed to the kernel at 'finish';
        // ending the socket here converts the close-header contract into a
        // deterministic close even if a slow or nonterminating upload keeps
        // writing request bytes afterwards.
        socket.end();
      }
    };
    if (res.writableFinished) {
      closeSocket();
    } else {
      res.once('finish', closeSocket);
    }
  }
}

export function writeBodyTooLarge(
  res: http.ServerResponse,
  limitBytes: number,
): void {
  writeEarlyAdmissionRejection(
    res,
    413,
    {},

    JSON.stringify({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: `Request body exceeds maximum uncompressed size of ${limitBytes} bytes`,
        data: { maxBytes: limitBytes },
      },
      id: null,
    }),
  );
}

export function writeUnsupportedContentEncoding(
  res: http.ServerResponse,
): void {
  writeEarlyAdmissionRejection(
    res,
    415,
    { 'Accept-Encoding': 'identity' },
    JSON.stringify({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message:
          'Unsupported Content-Encoding: only identity request bodies are accepted',
        data: { acceptedContentEncoding: 'identity' },
      },
      id: null,
    }),
  );
}
