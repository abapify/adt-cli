import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { canonicalizeControlPlaneJson } from './canonical';
import {
  ControlPlaneContractError,
  type ControlPlaneTrustAnchor,
} from './types';
import { contractError, parseIsoTimestamp } from './validate-core';

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u;

function decodeBase64(value: string, path: string): Buffer {
  if (!BASE64_PATTERN.test(value) || value.length % 4 !== 0) {
    contractError(
      'CP_SIGNATURE_MALFORMED_BASE64',
      `${path} must be canonical base64.`,
    );
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length === 0 || decoded.toString('base64') !== value) {
    contractError(
      'CP_SIGNATURE_MALFORMED_BASE64',
      `${path} must be canonical base64.`,
    );
  }
  return decoded;
}

function anchorWithinValidity(
  anchor: ControlPlaneTrustAnchor,
  now: string,
): boolean {
  const nowMs = parseIsoTimestamp(now, 'validationInput.now');
  if (
    anchor.validFrom !== undefined &&
    nowMs < parseIsoTimestamp(anchor.validFrom, 'trustAnchor.validFrom')
  ) {
    return false;
  }
  if (
    anchor.validUntil !== undefined &&
    nowMs >= parseIsoTimestamp(anchor.validUntil, 'trustAnchor.validUntil')
  ) {
    return false;
  }
  return true;
}

function publicKeyFromAnchor(anchor: ControlPlaneTrustAnchor): KeyObject {
  const der = decodeBase64(
    anchor.publicKeySpkiBase64,
    'trustAnchor publicKeySpkiBase64',
  );
  if (der.length !== 44) {
    contractError(
      'CP_SIGNATURE_MALFORMED_TRUST_ANCHOR',
      'Configured trust anchor must contain exactly one canonical Ed25519 SPKI DER value without trailing bytes.',
    );
  }
  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519') {
      contractError(
        'CP_SIGNATURE_TRUST_ANCHOR_NOT_ED25519',
        'Configured trust anchor is not an Ed25519 public key.',
      );
    }
    return key;
  } catch (error) {
    if (error instanceof ControlPlaneContractError) {
      throw error;
    }
    contractError(
      'CP_SIGNATURE_MALFORMED_TRUST_ANCHOR',
      'Configured trust anchor public key is malformed.',
    );
  }
}

/** Validate that a configured trust anchor is well-formed Ed25519 key material. */
export function validateControlPlaneTrustAnchor(
  anchor: ControlPlaneTrustAnchor,
): void {
  publicKeyFromAnchor(anchor);
  const validFrom =
    anchor.validFrom === undefined
      ? undefined
      : parseIsoTimestamp(anchor.validFrom, 'trustAnchor.validFrom');
  const validUntil =
    anchor.validUntil === undefined
      ? undefined
      : parseIsoTimestamp(anchor.validUntil, 'trustAnchor.validUntil');
  if (validFrom !== undefined && validUntil !== undefined) {
    if (validFrom >= validUntil) {
      contractError(
        'CP_SIGNATURE_INVALID_TRUST_ANCHOR_VALIDITY',
        'Configured trust anchor validFrom must be before validUntil.',
      );
    }
  }
}

/**
 * Verify an Ed25519 signature over canonical signed-payload bytes using only
 * externally supplied trust anchors. Bundle-carried key material is never input.
 */
export function verifyControlPlaneSignature(input: {
  readonly signedPayload: unknown;
  readonly signature: {
    readonly algorithm: string;
    readonly keyId: string;
    readonly value: string;
  };
  readonly trustAnchors: readonly ControlPlaneTrustAnchor[];
  readonly now: string;
}): { readonly keyId: string } {
  if (input.signature.algorithm !== 'Ed25519') {
    contractError(
      'CP_SIGNATURE_UNSUPPORTED_ALGORITHM',
      'Only Ed25519 bundle signatures are supported.',
    );
  }
  const matchingAnchors = input.trustAnchors.filter(
    (anchor) =>
      anchor.keyId === input.signature.keyId &&
      anchorWithinValidity(anchor, input.now),
  );
  if (matchingAnchors.length === 0) {
    contractError(
      'CP_SIGNATURE_UNTRUSTED_KEY',
      'Bundle signing key is not an active externally supplied trust anchor.',
    );
  }
  if (matchingAnchors.length > 1) {
    contractError(
      'CP_SIGNATURE_AMBIGUOUS_TRUST_ANCHOR',
      'Bundle signing key id resolves to multiple active trust anchors.',
    );
  }
  const signatureBytes = decodeBase64(input.signature.value, 'signature.value');
  if (signatureBytes.length !== 64) {
    contractError(
      'CP_SIGNATURE_INVALID_LENGTH',
      'Ed25519 signatures must decode to exactly 64 bytes.',
    );
  }
  const canonicalBytes = Buffer.from(
    canonicalizeControlPlaneJson(input.signedPayload),
    'utf8',
  );
  const publicKey = publicKeyFromAnchor(matchingAnchors[0]);
  const verified = verify(null, canonicalBytes, publicKey, signatureBytes);
  if (verified === false) {
    contractError(
      'CP_SIGNATURE_VERIFICATION_FAILED',
      'Bundle signature does not verify over the canonical signed payload.',
    );
  }
  return { keyId: input.signature.keyId };
}
