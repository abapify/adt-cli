import { BaseQuotaWindowedStore } from './quota-store';
import type { ControlPlaneQuotaStoreEvidence } from './quota-runtime-types';
import { ControlPlaneQuotaStoreUnavailableError } from './quota-runtime-types';
import { parseIsoTimestamp } from './validate-core';

export interface MockDistributedQuotaStoreFailureControl {
  failNextTransactions(count: number): void;
  overrideEvidenceAt(evidenceAt: string | undefined): void;
}

/**
 * Serialized async reference store for strict and failure-mode tests. It is a
 * mock/emulator of distributed semantics, not a production distributed service.
 */
export class MockDistributedControlPlaneQuotaStore
  extends BaseQuotaWindowedStore
  implements MockDistributedQuotaStoreFailureControl
{
  override readonly evidenceKind = 'mock-distributed-reference' as const;
  override readonly evidenceClass = 'mock' as const;
  #failuresRemaining = 0;
  #evidenceAtOverride: string | undefined;

  failNextTransactions(count: number): void {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new RangeError('failure count must be a non-negative safe integer');
    }
    this.#failuresRemaining = count;
  }

  overrideEvidenceAt(evidenceAt: string | undefined): void {
    if (evidenceAt !== undefined) {
      parseIsoTimestamp(evidenceAt, 'mock.evidenceAt');
    }
    this.#evidenceAtOverride = evidenceAt;
  }

  protected override evidence(now: string): ControlPlaneQuotaStoreEvidence {
    return Object.freeze({
      storeKind: this.evidenceKind,
      evidenceClass: this.evidenceClass,
      evidenceAt: this.#evidenceAtOverride ?? now,
    });
  }

  protected override async serialized<T>(operation: () => T): Promise<T> {
    return await super.serialized(() => {
      if (this.#failuresRemaining > 0) {
        this.#failuresRemaining -= 1;
        throw new ControlPlaneQuotaStoreUnavailableError(
          'Mock distributed quota store transaction failure.',
        );
      }
      return operation();
    });
  }
}
