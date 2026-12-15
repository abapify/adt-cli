import type { ControlPlaneQuotaAccountant } from './quota-accountant';
import type {
  ControlPlaneQuotaAdmissionInput,
  ControlPlaneQuotaDecision,
} from './quota-runtime-types';

/** Fail-closed denial raised before a mocked or real SAP network start. */
export class ControlPlaneSapNetworkStartDeniedError extends Error {
  override readonly name = 'ControlPlaneSapNetworkStartDeniedError';

  constructor(readonly decision: ControlPlaneQuotaDecision) {
    super(
      `Control-plane quota denied SAP network start (${decision.reasonCode}). ${decision.reason}`,
    );
  }
}

/**
 * Explicit transport-seam adapter for SAP network-start accounting.
 *
 * The caller must invoke `run` once for every actual network attempt. The
 * adapter itself deliberately has no hidden retry model: retry loops compose
 * it per attempt, so internal retries consume additional SAP-start cost or an
 * explicit reservation cost instead of becoming invisible. This module does
 * not claim that every production transport is already wired to use it.
 */
export class ControlPlaneSapNetworkStartAdmissionRunner {
  constructor(private readonly accountant: ControlPlaneQuotaAccountant) {}

  async run<T>(
    admission: ControlPlaneQuotaAdmissionInput,
    startNetworkAttempt: () => Promise<T>,
  ): Promise<T> {
    const decision = await this.accountant.admitSapNetworkStart(admission);
    if (decision.decision === 'deny') {
      throw new ControlPlaneSapNetworkStartDeniedError(decision);
    }
    const authorityBoundary =
      await this.accountant.revalidateSapNetworkStartAuthority(admission);
    if (authorityBoundary.decision === 'deny') {
      throw new ControlPlaneSapNetworkStartDeniedError(authorityBoundary);
    }
    // The final authority check and this call have no intervening await. If
    // the attempt fails after this point, consumption stands because network
    // work was actually started; denial before this line consumes no SAP-start
    // unit unless admission already committed conservative exposure evidence.
    return await startNetworkAttempt();
  }
}
