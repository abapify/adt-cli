/** Bounded response-body readers for HTTP error diagnostics. */

/** Error responses keep at most this much body for diagnostics. */
export const ERROR_BODY_SNIPPET_BYTES = 64 * 1024;

export function contentLengthExceedsLimit(
  contentLength: string | null,
  maxBytes: number,
): number | undefined {
  if (!contentLength || !/^\d+$/.test(contentLength)) return undefined;

  const parsed = Number(contentLength);
  return Number.isSafeInteger(parsed) && parsed > maxBytes ? parsed : undefined;
}

/**
 * Read at most `limit` bytes of an HTTP error body, truncating cleanly. HTTP
 * failures must surface as AdtError diagnostics — never as
 * AdtResponseTooLargeError, which is reserved for oversized successful
 * source bodies.
 */
interface CapturedErrorChunks {
  chunks: Uint8Array[];
  receivedBytes: number;
}

async function cancelErrorBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The stream may already be consumed; cancellation is best-effort.
  }
}

async function readErrorChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
): Promise<CapturedErrorChunks> {
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  try {
    while (receivedBytes < limit) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = limit - receivedBytes;
      const take = value.subarray(0, Math.min(value.byteLength, remaining));
      chunks.push(take);
      receivedBytes += take.byteLength;
      if (take.byteLength < value.byteLength) break;
    }
  } finally {
    // Truncated or complete, release the body without aborting the attempt:
    // a retryable status must keep its next attempt usable.
    try {
      await reader.cancel();
    } catch {
      // Stream already closed or errored; nothing further to release.
    }
    reader.releaseLock();
  }
  return { chunks, receivedBytes };
}

function decodeErrorChunks(captured: CapturedErrorChunks): string {
  const combined = new Uint8Array(captured.receivedBytes);
  let offset = 0;
  for (const chunk of captured.chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

export async function readErrorBodySnippet(
  response: Response,
  limit: number,
): Promise<string> {
  const declaredBytes = contentLengthExceedsLimit(
    response.headers.get('content-length'),
    limit,
  );
  if (declaredBytes !== undefined) {
    await cancelErrorBody(response);
    return '';
  }
  if (!response.body) return '';
  const captured = await readErrorChunks(response.body.getReader(), limit);
  return decodeErrorChunks(captured);
}
