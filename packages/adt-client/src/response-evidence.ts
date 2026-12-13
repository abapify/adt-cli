import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Minimal terminal-response evidence retained for one scoped logical read.
 * `null` means the terminal response was captured and had no ETag; an absent
 * capture object means the operation never reached the adapter capture seam.
 */
export interface AdtResponseEvidence {
  readonly etag: string | null;
}

export interface AdtResponseEvidenceCaptureResult<T> {
  readonly result: T;
  readonly evidence: AdtResponseEvidence | undefined;
}

interface AdtResponseEvidenceCapture {
  evidence?: AdtResponseEvidence;
}

interface EvidenceHeaders {
  get(name: string): string | null;
}

export interface AdtResponseEvidenceSource {
  readonly headers: EvidenceHeaders;
}

const adtResponseEvidenceStorage =
  new AsyncLocalStorage<AdtResponseEvidenceCapture>();

/**
 * Run one logical operation with isolated response-evidence state. The scope
 * is deliberately internal to adt-client: it is a trust-boundary seam for
 * protocol evidence, not a general response-header API.
 */
export async function runWithAdtResponseEvidenceCapture<T>(
  operation: () => Promise<T>,
): Promise<AdtResponseEvidenceCaptureResult<T>> {
  const capture: AdtResponseEvidenceCapture = {};
  const result = await adtResponseEvidenceStorage.run(capture, operation);
  return { result, evidence: capture.evidence };
}

/**
 * Record only the terminal response's ETag evidence. No body, URL, cookie,
 * authorization value, or unrelated response header is retained.
 */
export function captureAdtResponseEvidence(
  response: AdtResponseEvidenceSource,
): void {
  const capture = adtResponseEvidenceStorage.getStore();
  if (!capture) return;
  capture.evidence = Object.freeze({ etag: response.headers.get('etag') });
}
