import { controlPlaneAssignmentIsCurrent } from './assignment-current';
import { controlPlaneBundleAuthorityIsCurrent } from './authority';
import { digestControlPlaneJson } from './canonical';
import { controlPlaneAccountingPrincipalIdentity } from './quota-principal';
import type { ControlPlaneAuthorizationSnapshot } from './runtime-types';
import type {
  ControlPlaneDeploymentContext,
  ControlPlaneRuntimeSurface,
} from './types';
import type { ControlPlaneQuotaLeaseKind } from './quota-runtime-types';
import { parseIsoTimestamp } from './validate-core';

export interface ControlPlaneConcurrencyLeaseRequirement {
  readonly keyDigest: string;
  readonly limit: number;
  readonly dimension: ControlPlaneQuotaLeaseKind;
  readonly profileId: string;
}

export interface ControlPlaneConcurrencyLease {
  readonly release: () => void;
  readonly requirements: readonly ControlPlaneConcurrencyLeaseRequirement[];
}

interface Waiter {
  readonly requirements: readonly ControlPlaneConcurrencyLeaseRequirement[];
  readonly grant: () => void;
  readonly cancel: () => void;
}

function abortError(signal: AbortSignal | undefined): Error {
  const reason = signal?.reason;
  const error = new Error(
    reason instanceof Error
      ? reason.message
      : 'The control-plane lease wait was aborted.',
    { cause: reason },
  );
  error.name = 'AbortError';
  return error;
}

function compareUtf16(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * FIFO multi-resource lease allocator. A grant is atomic across every required
 * instantaneous dimension; cancellation removes only queued waiters and release
 * is exactly once. These leases are never represented as windowed refunds.
 */
export class ControlPlaneConcurrencyLeaseAllocator {
  readonly #active = new Map<string, number>();
  readonly #queue: Waiter[] = [];

  #canGrant(
    requirements: readonly ControlPlaneConcurrencyLeaseRequirement[],
  ): boolean {
    return requirements.every(
      (requirement) =>
        (this.#active.get(requirement.keyDigest) ?? 0) < requirement.limit,
    );
  }

  #increment(
    requirements: readonly ControlPlaneConcurrencyLeaseRequirement[],
  ): void {
    for (const requirement of requirements) {
      this.#active.set(
        requirement.keyDigest,
        (this.#active.get(requirement.keyDigest) ?? 0) + 1,
      );
    }
  }

  #decrement(
    requirements: readonly ControlPlaneConcurrencyLeaseRequirement[],
  ): void {
    for (const requirement of requirements) {
      const active = this.#active.get(requirement.keyDigest) ?? 0;
      if (active <= 0) {
        throw new Error('control-plane lease release without an active lease');
      }
      if (active === 1) this.#active.delete(requirement.keyDigest);
      else this.#active.set(requirement.keyDigest, active - 1);
    }
  }

  #grantNext(): void {
    // FIFO means a later waiter may not overtake an ungrantable head. When
    // the head is grantable, keep draining while capacity remains because
    // one multi-resource release can make several independent waiters fit.
    let next = this.#queue.at(0);
    while (next && this.#canGrant(next.requirements)) {
      this.#queue.shift();
      this.#increment(next.requirements);
      next.grant();
      next = this.#queue.at(0);
    }
  }

  #normalizedRequirements(
    requirements: readonly ControlPlaneConcurrencyLeaseRequirement[],
  ): readonly ControlPlaneConcurrencyLeaseRequirement[] {
    const unique = new Map(
      requirements.map((requirement) => {
        const captured = Object.freeze({ ...requirement });
        return [captured.keyDigest, captured] as const;
      }),
    );
    return Object.freeze([...unique.values()]);
  }

  #queuedLease(
    normalized: readonly ControlPlaneConcurrencyLeaseRequirement[],
    signal: AbortSignal | undefined,
  ): Promise<ControlPlaneConcurrencyLease> {
    return new Promise<ControlPlaneConcurrencyLease>((resolve, reject) => {
      const cleanup = () => {
        signal?.removeEventListener('abort', entry.cancel);
      };
      const entry: Waiter = {
        requirements: normalized,
        grant: () => {
          cleanup();
          resolve(this.#lease(normalized));
        },
        cancel: () => {
          const index = this.#queue.indexOf(entry);
          if (index < 0) return;
          this.#queue.splice(index, 1);
          cleanup();
          reject(abortError(signal));
          this.#grantNext();
        },
      };
      this.#queue.push(entry);
      signal?.addEventListener('abort', entry.cancel, { once: true });
      if (signal?.aborted) entry.cancel();
    });
  }

  acquire(
    requirements: readonly ControlPlaneConcurrencyLeaseRequirement[],
    signal?: AbortSignal,
  ): Promise<ControlPlaneConcurrencyLease> {
    const normalized = this.#normalizedRequirements(requirements);
    if (signal?.aborted) return Promise.reject(abortError(signal));
    if (this.#queue.length === 0 && this.#canGrant(normalized)) {
      this.#increment(normalized);
      return Promise.resolve(this.#lease(normalized));
    }
    return this.#queuedLease(normalized, signal);
  }

  #lease(
    requirements: readonly ControlPlaneConcurrencyLeaseRequirement[],
  ): ControlPlaneConcurrencyLease {
    let released = false;
    return Object.freeze({
      requirements,
      release: () => {
        if (released) return;
        released = true;
        this.#decrement(requirements);
        this.#grantNext();
      },
    });
  }

  get waiting(): number {
    return this.#queue.length;
  }
}

interface LeaseRequirementInput {
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly runtimeSurface: ControlPlaneRuntimeSurface;
  readonly kind: ControlPlaneQuotaLeaseKind;
  readonly deployment: ControlPlaneDeploymentContext;
  readonly runtimeInstanceId: string;
  readonly now: string;
}

interface LeaseKeyInput {
  readonly policyFamily: 'quotaPolicy' | 'serverCeilings';
  readonly profileId: string;
  readonly principalScoped: boolean;
  readonly approximate: boolean;
}

function leaseKeyDigest(
  input: LeaseRequirementInput,
  key: LeaseKeyInput,
): string {
  return digestControlPlaneJson({
    keyVersion: 'control-plane-concurrency-lease/v1',
    policyFamily: key.policyFamily,
    dimension: input.kind,
    profileId: key.profileId,
    scope: key.principalScoped ? 'principal' : 'deployment',
    principal: key.principalScoped
      ? controlPlaneAccountingPrincipalIdentity(input.snapshot.principal)
      : null,
    deployment: input.deployment,
    runtimeSurface: input.runtimeSurface,
    runtimeInstanceId: key.approximate ? input.runtimeInstanceId : null,
  });
}

function selectedLeaseRefs(
  snapshot: ControlPlaneAuthorizationSnapshot,
  nowMs: number,
): {
  readonly ceilingRefs: ReadonlySet<string>;
  readonly quotaRefs: ReadonlySet<string>;
} {
  const ceilingRefs = new Set<string>();
  const quotaRefs = new Set<string>();
  for (const assignment of snapshot.quotaRoleAssignments) {
    if (!controlPlaneAssignmentIsCurrent(assignment, snapshot, nowMs)) {
      continue;
    }
    for (const ref of assignment.scope.serverCeilingProfileRefs ?? []) {
      ceilingRefs.add(ref);
    }
    for (const ref of assignment.scope.quotaProfileRefs ?? []) {
      quotaRefs.add(ref);
    }
  }
  return { ceilingRefs, quotaRefs };
}

function ceilingLeaseRequirements(
  input: LeaseRequirementInput,
  refs: ReadonlySet<string>,
): ControlPlaneConcurrencyLeaseRequirement[] {
  return (input.snapshot.serverCeilings?.profiles ?? [])
    .filter((profile) => refs.has(profile.profileId))
    .flatMap((profile) =>
      profile.ceilings
        .filter(
          (ceiling) =>
            ceiling.dimension === input.kind &&
            ceiling.surfaces.includes(input.runtimeSurface),
        )
        .map((ceiling) =>
          Object.freeze({
            keyDigest: leaseKeyDigest(input, {
              policyFamily: 'serverCeilings',
              profileId: profile.profileId,
              principalScoped: false,
              approximate: false,
            }),
            limit: ceiling.limit,
            dimension: input.kind,
            profileId: profile.profileId,
          }),
        ),
    );
}

function quotaDimensionLeaseRequirement(
  input: LeaseRequirementInput,
  profileId: string,
  dimension: NonNullable<
    ControlPlaneAuthorizationSnapshot['quotaPolicy']
  >['profiles'][number]['dimensions'][number],
): ControlPlaneConcurrencyLeaseRequirement | undefined {
  if (dimension.dimension !== input.kind) return undefined;
  if (!dimension.surfaces.includes(input.runtimeSurface)) return undefined;
  if (dimension.mode === 'disabled' || dimension.limit === undefined) {
    return undefined;
  }
  const approximate = dimension.mode === 'bounded_local_approximation';
  return Object.freeze({
    keyDigest: leaseKeyDigest(input, {
      policyFamily: 'quotaPolicy',
      profileId,
      principalScoped: true,
      approximate,
    }),
    limit: approximate
      ? (dimension.localAllocation ?? dimension.limit)
      : dimension.limit,
    dimension: input.kind,
    profileId,
  });
}

function quotaLeaseRequirements(
  input: LeaseRequirementInput,
  refs: ReadonlySet<string>,
): ControlPlaneConcurrencyLeaseRequirement[] {
  return (input.snapshot.quotaPolicy?.profiles ?? [])
    .filter((profile) => refs.has(profile.profileId))
    .flatMap((profile) =>
      profile.dimensions.flatMap((dimension) => {
        const requirement = quotaDimensionLeaseRequirement(
          input,
          profile.profileId,
          dimension,
        );
        return requirement ? [requirement] : [];
      }),
    );
}

/** Derive instantaneous lease requirements without turning them into windowed quota state. */
export function controlPlaneConcurrencyLeaseRequirements(
  input: LeaseRequirementInput,
): readonly ControlPlaneConcurrencyLeaseRequirement[] {
  const nowMs = parseIsoTimestamp(input.now, 'quota.now');
  if (!controlPlaneBundleAuthorityIsCurrent(input.snapshot, input.now)) {
    return Object.freeze([]);
  }
  const refs = selectedLeaseRefs(input.snapshot, nowMs);
  return Object.freeze(
    [
      ...ceilingLeaseRequirements(input, refs.ceilingRefs),
      ...quotaLeaseRequirements(input, refs.quotaRefs),
    ].sort((left, right) => compareUtf16(left.keyDigest, right.keyDigest)),
  );
}

export interface ControlPlaneLeaseOperationRunner {
  run<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}

/**
 * Narrowing composition around an existing operation runner such as
 * SapRequestSemaphore. The inner runner remains the local concurrency control;
 * this wrapper only adds atomic control-plane lease admission around it.
 */
export class ControlPlaneLeaseBoundOperationRunner implements ControlPlaneLeaseOperationRunner {
  constructor(
    private readonly inner: ControlPlaneLeaseOperationRunner,
    private readonly allocator: ControlPlaneConcurrencyLeaseAllocator,
    private readonly requirementsForOperation: () => readonly ControlPlaneConcurrencyLeaseRequirement[],
  ) {}

  async run<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const requirements = this.requirementsForOperation();
    if (requirements.length === 0)
      return await this.inner.run(operation, signal);
    const lease = await this.allocator.acquire(requirements, signal);
    try {
      const result = await this.inner.run(operation, signal);
      lease.release();
      return result;
    } catch (error) {
      lease.release();
      throw error;
    }
  }
}
