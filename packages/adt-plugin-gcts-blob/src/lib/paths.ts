/**
 * Conservative parsers for repository-relative gCTS blob paths.
 *
 * Evidence inspected for this slice includes both repository-root layouts
 * (`objects/...`) and a simple `src/` prefix (`src/objects/...`). These
 * helpers intentionally do not claim support for namespace encodings or
 * object-name forms that were not part of that evidence.
 */

export interface ParsedGctsBlobPath {
  /** SAP object type directory, for example `PROG` or `CLAS`. */
  objectType: string;
  /** Owning object name directory, for example `ZPROGRAM`. */
  objectName: string;
  /** Artifact type encoded in the filename, for example `PROG` or `DYNP`. */
  artifactType: string;
  /** Artifact name encoded after the separating space in the filename. */
  artifactName: string;
  /** Whether this is the root object artifact or an owned sub-object artifact. */
  artifactKind: 'object' | 'subobject';
  /** Simple repository-root prefix before `objects`, for example `src`. */
  repositoryRoot?: string;
}

export interface ParsedGctsNametabPath {
  /** Nametab table name, for example `TADIR` or `SEOCLASS`. */
  table: string;
  /** Simple repository-root prefix before `.gctsmetadata`, for example `src`. */
  repositoryRoot?: string;
}

const ROOT_SEGMENT = String.raw`[A-Za-z0-9_-]+`;
const ROOT_PREFIX_PATTERN = String.raw`(?:(?<root>${ROOT_SEGMENT}(?:\/${ROOT_SEGMENT})*)\/)?`;

const OBJECT_BLOB_PATH = new RegExp(
  `^${ROOT_PREFIX_PATTERN}objects\/` +
    String.raw`(?<objectType>[A-Z0-9]+)\/(?<objectName>[A-Z0-9_]+)\/` +
    String.raw`(?<artifactType>[A-Z0-9]+) (?<artifactName>\S+)\.asx\.json$`,
);

const NAMETAB_PATH = new RegExp(
  `^${ROOT_PREFIX_PATTERN}` +
    String.raw`\.gctsmetadata\/nametabs\/(?<table>[A-Z0-9_]+)\.asx\.json$`,
);

/**
 * Parse an evidenced object blob path such as:
 *
 * - `objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json`
 * - `objects/PROG/ZPROGRAM/DYNP 1000.asx.json`
 * - `src/objects/CLAS/ZCL_IM_GCTS_BADI/CLAS ZCL_IM_GCTS_BADI.asx.json`
 *
 * Returns `undefined` instead of guessing for unrecognized paths.
 */
export function parseGctsBlobPath(
  path: string,
): ParsedGctsBlobPath | undefined {
  const groups = OBJECT_BLOB_PATH.exec(path)?.groups;
  if (!groups) return undefined;

  const objectType = groups.objectType;
  const objectName = groups.objectName;
  const artifactType = groups.artifactType;
  const artifactName = groups.artifactName;

  if (artifactType === objectType && artifactName !== objectName) {
    return undefined;
  }

  return {
    objectType,
    objectName,
    artifactType,
    artifactName,
    artifactKind: artifactType === objectType ? 'object' : 'subobject',
    ...(groups.root === undefined ? {} : { repositoryRoot: groups.root }),
  };
}

/**
 * Parse an evidenced nametab metadata path such as:
 *
 * - `.gctsmetadata/nametabs/TADIR.asx.json`
 * - `src/.gctsmetadata/nametabs/SEOCLASS.asx.json`
 *
 * Returns `undefined` instead of guessing for unrecognized paths.
 */
export function parseGctsNametabPath(
  path: string,
): ParsedGctsNametabPath | undefined {
  const groups = NAMETAB_PATH.exec(path)?.groups;
  if (!groups) return undefined;

  return {
    table: groups.table,
    ...(groups.root === undefined ? {} : { repositoryRoot: groups.root }),
  };
}
