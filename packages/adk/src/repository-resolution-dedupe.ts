import type {
  RepositoryObjectReference,
  TransportObjectReference,
} from './transport-source-manifest';
import { ddicUriSubtype } from './ddic-uri-subtype';
import { assertAdtUri } from '@abapify/adt-client';
import { compareText } from './text-compare';

/**
 * A direct repository-object row carries stronger ownership evidence than an
 * indirect leaf passthrough to the same repository object. The predicate
 * covers the owner families that LIMU leaves (MESS, DOMD, DTED, TABD, TABT)
 * resolve into: a direct R3TR row decides identity and deletion
 * deterministically, so a deleted direct row stays fail-closed even when an
 * active LIMU leaf for the same owner is also present.
 */
const DIRECT_OWNER_REPOSITORY_TYPES = new Set([
  'MSAG',
  'DOMA',
  'DTEL',
  'TABL',
  'TABL/DT',
  'TABL/DS',
]);

function isDirectOwnerRepositoryRow(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
): boolean {
  const repositoryType = repository.type.trim().toUpperCase();
  return (
    repository.pgmid.trim().toUpperCase() === 'R3TR' &&
    DIRECT_OWNER_REPOSITORY_TYPES.has(repositoryType) &&
    original.pgmid.trim().toUpperCase() === 'R3TR' &&
    original.type.trim().toUpperCase().split('/')[0] ===
      repositoryType.split('/')[0] &&
    original.name.trim().toUpperCase() === repository.name.trim().toUpperCase()
  );
}

/**
 * Direct-row precedence for owner families with indirect leaves: when
 * exactly one of two same-owner rows is a direct R3TR row, it supersedes
 * the indirect LIMU leaf deterministically — in both encounter orders — and
 * keeps its own deletion evidence. When both rows are direct or both are
 * indirect, the family-specific reconciliation decides instead.
 */
function directOwnerPrecedence(
  existing: TransportObjectResolution,
  candidate: TransportObjectResolution,
): 'existing' | 'candidate' | undefined {
  const existingDirect = isDirectOwnerRepositoryRow(
    existing.original,
    existing.repository,
  );
  const candidateDirect = isDirectOwnerRepositoryRow(
    candidate.original,
    candidate.repository,
  );
  if (existingDirect === candidateDirect) return undefined;
  return existingDirect ? 'existing' : 'candidate';
}

export type TransportObjectResolution = {
  original: TransportObjectReference;
  repository: RepositoryObjectReference;
  sourceTransport: string;
};

/** A direct row for the same canonical owner, independent of owner family. */
function isDirectCanonicalRepositoryRow(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
): boolean {
  const repositoryType = repository.type.trim().toUpperCase();
  return (
    repository.pgmid.trim().toUpperCase() === 'R3TR' &&
    original.pgmid.trim().toUpperCase() === 'R3TR' &&
    original.type.trim().toUpperCase().split('/')[0] ===
      repositoryType.split('/')[0] &&
    original.name.trim().toUpperCase() === repository.name.trim().toUpperCase()
  );
}

function subtypeConflictRepresentative(
  existing: TransportObjectResolution,
  candidate: TransportObjectResolution,
): TransportObjectResolution {
  const existingDirect = isDirectCanonicalRepositoryRow(
    existing.original,
    existing.repository,
  );
  const candidateDirect = isDirectCanonicalRepositoryRow(
    candidate.original,
    candidate.repository,
  );
  if (existingDirect !== candidateDirect) {
    return existingDirect ? existing : candidate;
  }
  const existingType = existing.repository.type.trim().toUpperCase();
  const candidateType = candidate.repository.type.trim().toUpperCase();
  return compareText([existingType, candidateType]) <= 0 ? existing : candidate;
}

/** Collapse contradictory PROG subtype evidence into one fail-closed row. */
function conflictingProgSubtypeResolution(
  existing: TransportObjectResolution,
  candidate: TransportObjectResolution,
): TransportObjectResolution {
  const existingType = existing.repository.type.trim().toUpperCase();
  const candidateType = candidate.repository.type.trim().toUpperCase();
  const subtypes: readonly [string, string] =
    compareText([existingType, candidateType]) <= 0
      ? [existingType, candidateType]
      : [candidateType, existingType];
  const mainType = existingType.split('/')[0] ?? existingType;
  const representative = subtypeConflictRepresentative(existing, candidate);
  const pgmid = representative.repository.pgmid.trim().toUpperCase();
  const name = representative.repository.name.trim().toUpperCase();
  const object = `${pgmid}/${mainType}/${name}`;
  return {
    ...representative,
    repository: {
      pgmid: representative.repository.pgmid,
      type: mainType,
      name: representative.repository.name,
      isDeleted:
        existing.repository.isDeleted || candidate.repository.isDeleted,
      resolutionDiagnostic: {
        code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
        message:
          'Transport evidence resolves one repository object to conflicting explicit subtypes.',
        details: { object, subtypes },
      },
    },
  };
}

/**
 * Collapse two same-family resolutions that share one dedup key. The
 * explicit subtype (PROG/I, PROG/P for programs; TABL/DT, TABL/DS for
 * DDIC tables/structures) dominates a bare main-type reference of the
 * same name; deletion evidence from either side is preserved on the winning
 * reference, and the losing bare reference is reconciled to the winning
 * subtype so the inventory-resolutions audit list reports the same resolved
 * object identity for both rows. Two bare references keep the first match:
 * they are plain duplicates. Conflicting explicit PROG subtypes cannot
 * describe two real objects because programs and includes share the R3TR PROG
 * namespace, so they collapse to a typed fail-closed diagnostic instead of a
 * first-row winner. The pre-existing TABL same-specificity behavior is kept
 * scoped and unchanged. Returns the resolution to store, or undefined to keep
 * the stored one.
 */
function collapseSubtypeFamilyResolutions(
  existing: TransportObjectResolution,
  candidate: TransportObjectResolution,
): TransportObjectResolution | undefined {
  const candidateType = candidate.repository.type.trim().toUpperCase();
  const existingType = existing.repository.type.trim().toUpperCase();
  const candidateHasSubtype = candidateType.includes('/');
  const existingHasSubtype = existingType.includes('/');
  if (
    existing.repository.resolutionDiagnostic?.code ===
    'REPOSITORY_OBJECT_SUBTYPE_CONFLICT'
  ) {
    return existing;
  }
  if (
    candidateHasSubtype &&
    existingHasSubtype &&
    candidateType !== existingType &&
    candidateType.split('/')[0] === 'PROG'
  ) {
    return conflictingProgSubtypeResolution(existing, candidate);
  }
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
const TABL_SOURCE_TYPES = new Set(['TABL', 'TABL/DT', 'TABL/DS']);

function repositoryDedupeKey(repository: RepositoryObjectReference): {
  key: string;
  collapseToMainType: boolean;
} {
  const repositoryType = repository.type.trim().toUpperCase();
  const collapseToMainType =
    repository.functionGroupName === undefined &&
    (PROG_SOURCE_TYPES.has(repositoryType) ||
      TABL_SOURCE_TYPES.has(repositoryType));
  return {
    key: JSON.stringify([
      repository.pgmid,
      collapseToMainType ? repositoryType.split('/')[0] : repository.type,
      repository.name,
    ]),
    collapseToMainType,
  };
}

/**
 * Reconcile the losing same-owner row's repository subtype to the winning
 * direct row (or the bare winner to the losing leaf's explicit subtype) so
 * the inventory-resolutions audit list reports one resolved object identity.
 * The winner's original, source transport, and deletion evidence stay
 * authoritative; two explicit subtypes never overwrite each other.
 */
function reconcileDirectWinnerSubtype(
  winner: TransportObjectResolution,
  loser: TransportObjectResolution,
): TransportObjectResolution {
  const winnerHasSubtype = winner.repository.type.includes('/');
  const loserHasSubtype = loser.repository.type.includes('/');
  if (winnerHasSubtype && !loserHasSubtype) {
    loser.repository.type = winner.repository.type;
  } else if (!winnerHasSubtype && loserHasSubtype) {
    winner.repository.type = loser.repository.type;
  }
  return winner;
}

/**
 * The TABL subtype a row's own explicit DDIC URI proves: `/ddic/tables/`
 * proves a table (`TABL/DT`), `/ddic/structures/` proves a structure
 * (`TABL/DS`). Only a row whose repository type is still bare can carry
 * undecided URI evidence — a resolved explicit subtype already decided the
 * model, and a LIMU leaf's URI is folded into its repository type during
 * resolution, so in practice this fires for direct `R3TR TABL` rows. Unsafe
 * or non-DDIC URIs prove nothing.
 */
function bareRowUriSubtype(
  resolution: TransportObjectResolution,
): 'TABL/DT' | 'TABL/DS' | undefined {
  if (resolution.repository.type.trim().toUpperCase() !== 'TABL') {
    return undefined;
  }
  const uri = resolution.original.uri?.trim();
  if (!uri) return undefined;
  try {
    // Split at the first delimiter instead of a suffix-stripping regex: a
    // malformed query with line breaks makes the regex rescan its suffix
    // (O(n^2) on adversarial transport metadata), while a split is linear.
    return ddicUriSubtype(assertAdtUri(uri).split(/[?#]/, 1)[0] ?? '');
  } catch {
    return undefined;
  }
}

/**
 * Collapse a direct bare-TABL row whose URI subtype evidence contradicts a
 * same-name leaf's explicit subtype into one fail-closed row. The direct
 * row stays authoritative — its provenance and deletion evidence survive —
 * and the unresolved contradiction is reported with the
 * `REPOSITORY_OBJECT_SUBTYPE_CONFLICT` diagnostic instead of silently
 * retyping the direct row to the leaf's model.
 */
function conflictingTablUriSubtypeResolution(
  bare: TransportObjectResolution,
  explicit: TransportObjectResolution,
  uriSubtype: 'TABL/DT' | 'TABL/DS',
): TransportObjectResolution {
  const explicitType = explicit.repository.type.trim().toUpperCase();
  const subtypes: readonly [string, string] =
    compareText([uriSubtype, explicitType]) <= 0
      ? [uriSubtype, explicitType]
      : [explicitType, uriSubtype];
  const representative = isDirectCanonicalRepositoryRow(
    bare.original,
    bare.repository,
  )
    ? bare
    : explicit;
  const pgmid = representative.repository.pgmid.trim().toUpperCase();
  const name = representative.repository.name.trim().toUpperCase();
  const mainType = 'TABL';
  const object = `${pgmid}/${mainType}/${name}`;
  return {
    ...representative,
    repository: {
      pgmid: representative.repository.pgmid,
      type: mainType,
      name: representative.repository.name,
      isDeleted: bare.repository.isDeleted || explicit.repository.isDeleted,
      resolutionDiagnostic: {
        code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
        message:
          'Transport evidence resolves one repository object to conflicting explicit subtypes.',
        details: { object, subtypes },
      },
    },
  };
}

/**
 * Subtype merge guard for a bare row merging with an explicit-subtype row
 * of the same repository owner: when the bare row's explicit DDIC URI
 * proves a different TABL subtype than the leaf names, the evidence is
 * contradictory and must fail closed instead of adopting the leaf subtype.
 * Returns the conflict resolution, or undefined when the merge may proceed.
 */
function tablUriSubtypeConflictOrNull(
  bare: TransportObjectResolution,
  explicit: TransportObjectResolution,
): TransportObjectResolution | undefined {
  const uriSubtype = bareRowUriSubtype(bare);
  if (uriSubtype === undefined) return undefined;
  const explicitType = explicit.repository.type.trim().toUpperCase();
  if (!explicitType.includes('/')) return undefined;
  return uriSubtype === explicitType
    ? undefined
    : conflictingTablUriSubtypeResolution(bare, explicit, uriSubtype);
}

function storeCollapsedResolution(
  objectsByRepositoryKey: Map<string, TransportObjectResolution>,
  key: string,
  resolution: TransportObjectResolution,
): void {
  const existing = objectsByRepositoryKey.get(key);
  if (existing) {
    const precedence = directOwnerPrecedence(existing, resolution);
    if (precedence === 'candidate') {
      const conflict = tablUriSubtypeConflictOrNull(resolution, existing);
      objectsByRepositoryKey.set(
        key,
        conflict ?? reconcileDirectWinnerSubtype(resolution, existing),
      );
      return;
    }
    if (precedence === 'existing') {
      const conflict = tablUriSubtypeConflictOrNull(existing, resolution);
      objectsByRepositoryKey.set(
        key,
        conflict ?? reconcileDirectWinnerSubtype(existing, resolution),
      );
      return;
    }
  }
  const merged = existing
    ? collapseSubtypeFamilyResolutions(existing, resolution)
    : resolution;
  if (merged) objectsByRepositoryKey.set(key, merged);
}

function shouldUseOrdinaryResolution(
  existing: TransportObjectResolution | undefined,
  resolution: TransportObjectResolution,
): boolean {
  if (!existing) return true;
  if (!isDirectOwnerRepositoryRow(resolution.original, resolution.repository)) {
    return false;
  }
  return !isDirectOwnerRepositoryRow(existing.original, existing.repository);
}

/**
 * Collapse same-repository rows deterministically. PROG- and TABL-family
 * subtypes share one repository namespace and use subtype-aware
 * reconciliation; direct R3TR owner rows (MSAG, DOMA, DTEL, TABL family)
 * supersede indirect LIMU leaf rows regardless of encounter order.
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
