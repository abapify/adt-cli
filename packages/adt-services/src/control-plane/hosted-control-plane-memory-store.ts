/**
 * Volatile in-memory reference adapter for tests and local process-scoped
 * experimentation. It is exported only through `@abapify/adt-services/testing`;
 * it is not durable or production persistence evidence.
 */

import {
  emptyHostedControlPlaneState,
  type HostedControlPlaneState,
} from './hosted-control-plane-types';
import type { HostedControlPlaneStateStore } from './hosted-control-plane-store';
import { validateHostedControlPlaneState } from './hosted-control-plane-validation';

export class InMemoryHostedControlPlaneStateStore implements HostedControlPlaneStateStore {
  private state: HostedControlPlaneState;

  constructor(tenantId: string, deploymentId: string) {
    this.state = emptyHostedControlPlaneState(tenantId, deploymentId);
  }

  read(): Promise<HostedControlPlaneState> {
    return Promise.resolve(structuredClone(this.state));
  }

  write(state: HostedControlPlaneState): Promise<void> {
    validateHostedControlPlaneState(state);
    this.state = structuredClone(state);
    return Promise.resolve();
  }
}
