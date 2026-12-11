/** Bounded successful-response body reading. */

import { contentLengthExceedsLimit } from './error-body';

/**
 * A response exceeded an explicit byte cap before its body was retained.
 * Deliberately carries size metadata only, never response text.
 */
export class AdtResponseTooLargeError extends Error {
  readonly code = 'ADT_RESPONSE_TOO_LARGE' as const;

  constructor(
    readonly maxBytes: number,
    readonly receivedBytes?: number,
  ) {
    super(`ADT response exceeds the ${maxBytes}-byte limit.`);
    this.name = 'AdtResponseTooLargeError';
  }
}

async function abortResponse(
  response: Response,
  abortController: AbortController,
): Promise<void> {
  abortController.abort();
  try {
    await response.body?.cancel();
  } catch {
    // A reader may already own the stream; its cancellation is handled there.
  }
}

interface CapturedByteChunks {
  chunks: Uint8Array[];
  receivedBytes: number;
}

async function readChunksWithinLimit(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
  abortController: AbortController,
): Promise<CapturedByteChunks> {
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      const nextReceivedBytes = receivedBytes + value.byteLength;
      if (nextReceivedBytes > maxBytes) {
        abortController.abort();
        try {
          await reader.cancel();
        } catch {
          // Abort is already enough to stop the transport if stream cancel fails.
        }
        throw new AdtResponseTooLargeError(maxBytes, nextReceivedBytes);
      }

      chunks.push(value);
      receivedBytes = nextReceivedBytes;
    }
  } finally {
    reader.releaseLock();
  }
  return { chunks, receivedBytes };
}

function decodeCapturedChunks(captured: CapturedByteChunks): string {
  const combined = new Uint8Array(captured.receivedBytes);
  let offset = 0;
  for (const chunk of captured.chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

export async function readResponseTextBounded(
  response: Response,
  maxBytes: number,
  abortController: AbortController,
): Promise<string> {
  const declaredBytes = contentLengthExceedsLimit(
    response.headers.get('content-length'),
    maxBytes,
  );
  if (declaredBytes !== undefined) {
    await abortResponse(response, abortController);
    throw new AdtResponseTooLargeError(maxBytes, declaredBytes);
  }
  if (!response.body) return '';
  const captured = await readChunksWithinLimit(
    response.body.getReader(),
    maxBytes,
    abortController,
  );
  return decodeCapturedChunks(captured);
}
