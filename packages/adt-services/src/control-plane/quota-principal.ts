import type { ControlPlaneCanonicalPrincipal } from './types';

/**
 * Stable identity tuple for quota and lease accounting. Credential assurance
 * and client attestation describe how the subject authenticated, not who the
 * subject is, so they must not split the principal's allowance.
 */
export function controlPlaneAccountingPrincipalIdentity(
  principal: ControlPlaneCanonicalPrincipal,
): ControlPlaneCanonicalPrincipal {
  return Object.freeze({
    kind: principal.kind,
    issuer: principal.issuer,
    subject: principal.subject,
    ...(principal.proxyNamespace === undefined
      ? {}
      : { proxyNamespace: principal.proxyNamespace }),
    ...(principal.tenant === undefined ? {} : { tenant: principal.tenant }),
  });
}
