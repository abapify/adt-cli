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
  claim?: AdtResponseEvidenceClaim;
  evidence?: AdtResponseEvidence;
}

/** Opaque correlation for the first logical adapter request in one capture scope. */
export type AdtResponseEvidenceClaim = object;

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
 * Claim the capture scope for the first logical adapter request entering it.
 * The claim is established before pre-dispatch hooks can start nested work;
 * later nested adapter requests receive no claim and cannot overwrite evidence.
 */
export function beginAdtResponseEvidenceCapture():
  AdtResponseEvidenceClaim | undefined {
  const capture = adtResponseEvidenceStorage.getStore();
  if (!capture || capture.claim) return undefined;
  const claim: AdtResponseEvidenceClaim = {};
  capture.claim = claim;
  return claim;
}

/**
 * Record only the terminal response's ETag evidence for the claiming logical
 * request. No body, URL, cookie, authorization value, or unrelated response
 * header is retained.
 */
export function captureAdtResponseEvidence(
  response: AdtResponseEvidenceSource,
  claim: AdtResponseEvidenceClaim | undefined,
): void {
  const capture = adtResponseEvidenceStorage.getStore();
  if (!capture) return;
  if (!claim) return;
  if (capture.claim !== claim) return;
  if (capture.evidence) return;
  capture.evidence = Object.freeze({ etag: response.headers.get('etag') });
}
