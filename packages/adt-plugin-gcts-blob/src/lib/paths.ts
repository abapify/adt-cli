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

const SIMPLE_SEGMENT = /^[A-Za-z0-9_-]+$/;
const OBJECT_TYPE = /^[A-Z0-9]+$/;
const OBJECT_NAME = /^[A-Z0-9_]+$/;
const TABLE_NAME = /^[A-Z0-9_]+$/;
const BLOB_FILENAME = /^([A-Z0-9]+) (\S+)\.asx\.json$/;

function splitRepositoryPath(path: string): string[] | undefined {
  if (
    path.length === 0 ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').includes('..')
  ) {
    return undefined;
  }
  const normalized = path.startsWith('./') ? path.slice(2) : path;
  const segments = normalized
    .split('/')
    .filter((segment) => segment.length > 0);
  return segments.length > 0 ? segments : undefined;
}

function repositoryRoot(
  segments: readonly string[],
  markerIndex: number,
): string | undefined | null {
  const root = segments.slice(0, markerIndex);
  if (root.length === 0) return undefined;
  if (!root.every((segment) => SIMPLE_SEGMENT.test(segment))) return null;
  return root.join('/');
}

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
  const segments = splitRepositoryPath(path);
  if (!segments) return undefined;

  const objectsIndex = segments.lastIndexOf('objects');
  if (objectsIndex < 0 || segments.length !== objectsIndex + 4) {
    return undefined;
  }

  const [, objectType, objectName, filename] = segments.slice(objectsIndex);
  if (!OBJECT_TYPE.test(objectType) || !OBJECT_NAME.test(objectName)) {
    return undefined;
  }

  const root = repositoryRoot(segments, objectsIndex);
  if (root === null) return undefined;

  const match = BLOB_FILENAME.exec(filename);
  if (!match) return undefined;
  const [, artifactType, artifactName] = match;
  if (!OBJECT_TYPE.test(artifactType) || artifactName.trim().length === 0) {
    return undefined;
  }

  if (artifactType === objectType && artifactName !== objectName) {
    return undefined;
  }

  const artifactKind = artifactType === objectType ? 'object' : 'subobject';

  return {
    objectType,
    objectName,
    artifactType,
    artifactName,
    artifactKind,
    ...(root === undefined ? {} : { repositoryRoot: root }),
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
  const segments = splitRepositoryPath(path);
  if (!segments) return undefined;

  const metadataIndex = segments.lastIndexOf('.gctsmetadata');
  if (metadataIndex < 0 || segments.length !== metadataIndex + 3) {
    return undefined;
  }
  if (segments[metadataIndex + 1] !== 'nametabs') return undefined;

  const filename = segments[metadataIndex + 2];
  if (!filename.endsWith('.asx.json')) return undefined;
  const table = filename.slice(0, -'.asx.json'.length);
  if (!TABLE_NAME.test(table)) return undefined;

  const root = repositoryRoot(segments, metadataIndex);
  if (root === null) return undefined;

  return {
    table,
    ...(root === undefined ? {} : { repositoryRoot: root }),
  };
}
