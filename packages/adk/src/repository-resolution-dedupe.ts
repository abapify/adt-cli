import type {
  RepositoryObjectReference,
  TransportObjectReference,
} from './transport-source-manifest';
import { compareText } from './text-compare';

/**
 * A direct repository-object row carries stronger ownership evidence than an
 * indirect leaf passthrough to the same repository object. This predicate is
 * deliberately MSAG-scoped: it exists to keep direct deleted message classes
 * fail-closed when a LIMU/MESS row for the same owner is also present.
 */
function isDirectMsagRepositoryRow(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
): boolean {
  return (
    repository.pgmid.trim().toUpperCase() === 'R3TR' &&
    repository.type.trim().toUpperCase() === 'MSAG' &&
    original.pgmid.trim().toUpperCase() === 'R3TR' &&
    original.type.trim().toUpperCase() === 'MSAG' &&
    original.name.trim().toUpperCase() === repository.name.trim().toUpperCase()
  );
}

export type TransportObjectResolution = {
  original: TransportObjectReference;
  repository: RepositoryObjectReference;
  sourceTransport: string;
};

/**
 * Collapse two PROG-family resolutions that share one dedup key. The
 * explicit subtype (PROG/I, PROG/P) dominates a bare PROG reference of the
 * same name; deletion evidence from either side is preserved on the winning
 * reference, and the losing bare reference is reconciled to the winning
 * subtype so the inventory-resolutions audit list reports the same resolved
 * object identity for both rows. Two bare or two explicit-subtype
 * references keep the first match unchanged: two bare rows are plain
 * duplicates, and two different explicit subtypes of one name cannot
 * describe two real objects (programs and includes share the R3TR PROG
 * namespace), so the contradiction keeps the first row deterministically.
 * Returns the resolution to store, or undefined to keep the stored one.
 */
function collapseProgFamilyResolutions(
  existing: TransportObjectResolution,
  candidate: TransportObjectResolution,
): TransportObjectResolution | undefined {
  const candidateType = candidate.repository.type.trim().toUpperCase();
  const existingType = existing.repository.type.trim().toUpperCase();
  const candidateHasSubtype = candidateType.includes('/');
  const existingHasSubtype = existingType.includes('/');
  if (candidateHasSubtype === existingHasSubtype) {
    // Same specificity: keep the first match, but deletion evidence stays
    // sticky — a deleted REPS leaf maps to the whole-program deletion of
    // its owner, so a deleted duplicate must not be silently dropped by an
    // earlier non-deleted reference of the same object.
    if (candidate.repository.isDeleted && !existing.repository.isDeleted) {
      return {
        ...existing,
        repository: { ...existing.repository, isDeleted: true },
      };
    }
    return undefined;
  }
  const winner = candidateHasSubtype ? candidate : existing;
  const loser = candidateHasSubtype ? existing : candidate;
  // Reconcile the collapsed bare reference to the winning subtype so the
  // inventory-resolutions audit list reports the resolved identity.
  loser.repository.type = winner.repository.type;
  return {
    ...winner,
    repository: {
      ...winner.repository,
      // Deletion evidence from the collapsed side stays on the winner: a
      // deleted REPS leaf already maps to the whole-program deletion of its
      // owner, and a deleted direct row must not lose its deletion to a
      // subtype merge.
      isDeleted: winner.repository.isDeleted || loser.repository.isDeleted,
    },
  };
}

const PROG_SOURCE_TYPES = new Set(['PROG', 'PROG/P', 'PROG/I']);

function repositoryDedupeKey(repository: RepositoryObjectReference): {
  key: string;
  collapseToMainType: boolean;
} {
  const repositoryType = repository.type.trim().toUpperCase();
  const collapseToMainType =
    PROG_SOURCE_TYPES.has(repositoryType) &&
    repository.functionGroupName === undefined;
  return {
    key: JSON.stringify([
      repository.pgmid,
      collapseToMainType ? repositoryType.split('/')[0] : repository.type,
      repository.name,
    ]),
    collapseToMainType,
  };
}

function storeCollapsedResolution(
  objectsByRepositoryKey: Map<string, TransportObjectResolution>,
  key: string,
  resolution: TransportObjectResolution,
): void {
  const existing = objectsByRepositoryKey.get(key);
  const merged = existing
    ? collapseProgFamilyResolutions(existing, resolution)
    : resolution;
  if (merged) objectsByRepositoryKey.set(key, merged);
}

function shouldUseOrdinaryResolution(
  existing: TransportObjectResolution | undefined,
  resolution: TransportObjectResolution,
): boolean {
  if (!existing) return true;
  if (!isDirectMsagRepositoryRow(resolution.original, resolution.repository)) {
    return false;
  }
  return !isDirectMsagRepositoryRow(existing.original, existing.repository);
}

/**
 * Collapse same-repository rows deterministically. PROG-family subtypes share
 * one repository namespace and use subtype-aware reconciliation; MSAG is the
 * scoped ownership exception to first-match deduplication.
 */
export function dedupeRepositoryResolutions(
  selectedResolutions: TransportObjectResolution[],
): TransportObjectResolution[] {
  const objectsByRepositoryKey = new Map<string, TransportObjectResolution>();
  for (const resolution of selectedResolutions) {
    const { key, collapseToMainType } = repositoryDedupeKey(
      resolution.repository,
    );
    if (collapseToMainType) {
      storeCollapsedResolution(objectsByRepositoryKey, key, resolution);
      continue;
    }
    const existing = objectsByRepositoryKey.get(key);
    if (shouldUseOrdinaryResolution(existing, resolution)) {
      objectsByRepositoryKey.set(key, resolution);
    }
  }
  return [...objectsByRepositoryKey.values()].sort(
    (left, right) =>
      compareText([left.repository.pgmid, right.repository.pgmid]) ||
      compareText([left.repository.type, right.repository.type]) ||
      compareText([left.repository.name, right.repository.name]),
  );
}
