import type { ControlPlaneAuthorizationSnapshot } from './runtime-types';
import type { ControlPlaneRoleAssignment } from './types';
import { parseIsoTimestamp } from './validate-core';

function assignmentOfflineEvidenceIsFresh(
  assignment: ControlPlaneRoleAssignment,
  snapshot: ControlPlaneAuthorizationSnapshot,
  nowMs: number,
): boolean {
  if (snapshot.lastSuccessfulSyncAt === undefined) return false;
  const syncedAtMs = parseIsoTimestamp(
    snapshot.lastSuccessfulSyncAt,
    'snapshot.lastSuccessfulSyncAt',
  );
  return (
    syncedAtMs <= nowMs &&
    (nowMs - syncedAtMs) / 1000 <= assignment.maxOfflineUseSeconds
  );
}

/** Shared temporal/offline/revocation evaluation for role-referenced policy selection. */
export function controlPlaneAssignmentIsCurrent(
  assignment: ControlPlaneRoleAssignment,
  snapshot: ControlPlaneAuthorizationSnapshot,
  nowMs: number,
): boolean {
  const notBeforeMs = parseIsoTimestamp(
    assignment.notBefore,
    'assignment.notBefore',
  );
  const expiresAtMs = parseIsoTimestamp(
    assignment.expiresAt,
    'assignment.expiresAt',
  );
  if (nowMs < notBeforeMs || nowMs >= expiresAtMs) return false;
  if (!assignmentOfflineEvidenceIsFresh(assignment, snapshot, nowMs)) {
    return false;
  }
  if (assignment.revocationGeneration === undefined) return true;
  if (snapshot.identityRoleScopesGeneration === undefined) return false;
  return (
    snapshot.identityRoleScopesGeneration < assignment.revocationGeneration
  );
}
