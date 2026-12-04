import type { AdkContext } from './base/context';
import { isAdkLoadedMetadataProvider } from './base/loaded-metadata';
import { createAdkFactory } from './factory';
import { classifyMetadataLoadFailure } from './metadata-load-failure';
import {
  deletedMetadataEntry,
  metadataSnapshotEntry,
  unavailableEntry,
  unsupportedEnhoEntry,
} from './manifest-entry-builders';
import { hasDirectEnhoXhhEvidence } from './transport-object-identity';
import type {
  TransportSourceDiagnostic,
  TransportSourceManifestEntry,
  TransportSourceManifestObject,
} from './transport-source-manifest';

const VERSIONS_RELATION = 'http://www.sap.com/adt/relations/versions';

interface EnhoObjectReference {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  uri?: string;
}

interface EnhoRepositoryReference {
  pgmid: string;
  type: string;
  name: string;
  isDeleted: boolean;
  resolutionDiagnostic?: TransportSourceDiagnostic;
}

function objectIdentity(
  reference: EnhoObjectReference,
  packageName?: string,
): TransportSourceManifestObject {
  return {
    pgmid: reference.pgmid,
    type: reference.type,
    name: reference.name,
    ...(packageName ? { packageName } : {}),
  };
}

function repositoryOwner(
  entry: TransportSourceManifestEntry,
  original: EnhoObjectReference,
  repository: EnhoRepositoryReference,
  packageName?: string,
): TransportSourceManifestEntry {
  const differs =
    repository.pgmid !== original.pgmid ||
    repository.type !== original.type ||
    repository.name !== original.name;
  if (!differs) return entry;
  return {
    ...entry,
    repositoryObject: {
      pgmid: repository.pgmid,
      type: repository.type,
      name: repository.name,
      ...(packageName ? { packageName } : {}),
    },
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function linkRecords(
  metadata: Record<string, unknown>,
): Record<string, unknown>[] {
  const values = [metadata['link'], metadata['links']];
  return values
    .flatMap((value) => {
      if (Array.isArray(value)) return value.map(asRecord);
      return [asRecord(value)];
    })
    .filter((link): link is Record<string, unknown> => Boolean(link));
}

function hasVersionsEvidence(metadata: Record<string, unknown>): boolean {
  return linkRecords(metadata).some(
    (link) => link['rel'] === VERSIONS_RELATION,
  );
}

function packageNameOf(metadata: Record<string, unknown>): string | undefined {
  const packageRef = asRecord(metadata['packageRef']);
  const name = packageRef?.['name'];
  return typeof name === 'string' && name.trim() ? name : undefined;
}

function unsupportedFailure(
  original: EnhoObjectReference,
  repository: EnhoRepositoryReference,
  sourceTransport: string,
  diagnostic: TransportSourceDiagnostic,
): TransportSourceManifestEntry[] {
  const entry = unavailableEntry(
    objectIdentity(original),
    { id: 'object' },
    sourceTransport,
    'unsupported',
    diagnostic,
  );
  return [repositoryOwner(entry, original, repository)];
}

interface UnsupportedEnhoInput {
  original: EnhoObjectReference;
  repository: EnhoRepositoryReference;
  sourceTransport: string;
  message: string;
  packageName?: string;
}

function unsupportedEnho(
  input: UnsupportedEnhoInput,
): TransportSourceManifestEntry[] {
  const entry = unsupportedEnhoEntry(
    objectIdentity(input.original, input.packageName),
    input.sourceTransport,
    input.message,
  );
  return [
    repositoryOwner(entry, input.original, input.repository, input.packageName),
  ];
}

interface EnhoLoadableModel {
  load?: () => Promise<unknown>;
  objectUri?: string;
}

function requireLoadable(
  model: EnhoLoadableModel,
): asserts model is EnhoLoadableModel & { load: () => Promise<unknown> } {
  if (typeof model.load !== 'function') {
    throw new Error('ENHO model is not loadable');
  }
}

function requireObjectUri(model: EnhoLoadableModel): void {
  if (typeof model.objectUri !== 'string') {
    throw new Error('ENHO model exposes no object URI');
  }
  if (!model.objectUri) {
    throw new Error('ENHO model exposes an empty object URI');
  }
}

async function loadEnhoMetadata(
  repository: EnhoRepositoryReference,
  ctx: AdkContext,
): Promise<Record<string, unknown>> {
  const model = createAdkFactory(ctx).get(
    repository.name,
    repository.type,
  ) as EnhoLoadableModel;
  requireLoadable(model);
  await model.load();
  if (!isAdkLoadedMetadataProvider(model)) {
    throw new Error('ENHO model exposes no metadata snapshot');
  }
  const metadata = model.metadataSnapshot();
  if (!metadata) throw new Error('ENHO model exposes no metadata object');
  requireObjectUri(model);
  return metadata;
}

/** Build the fail-closed or active-head entries owned by the ENHO/XHH policy. */
export async function buildEnhoObjectEntries(
  original: EnhoObjectReference,
  repository: EnhoRepositoryReference,
  sourceTransport: string,
  ctx: AdkContext,
): Promise<TransportSourceManifestEntry[]> {
  if (repository.resolutionDiagnostic) {
    return unsupportedFailure(
      original,
      repository,
      sourceTransport,
      repository.resolutionDiagnostic,
    );
  }
  if (!hasDirectEnhoXhhEvidence(original, repository)) {
    return unsupportedEnho({
      original,
      repository,
      sourceTransport,
      message:
        'ENHO materialization requires direct consistent ENHO/XHH subtype evidence; unsupported subtypes and evidence-missing rows fail closed.',
    });
  }
  if (repository.isDeleted) {
    const entry = deletedMetadataEntry(
      objectIdentity(original),
      sourceTransport,
    );
    return [repositoryOwner(entry, original, repository)];
  }

  let metadata: Record<string, unknown>;
  try {
    metadata = await loadEnhoMetadata(repository, ctx);
  } catch (error) {
    const failure = classifyMetadataLoadFailure(error);
    return unsupportedFailure(original, repository, sourceTransport, {
      code: failure.code,
      message: `SAP ADT rejected repository object metadata retrieval (${failure.detail}).`,
    });
  }

  const packageName = packageNameOf(metadata);
  if (hasVersionsEvidence(metadata)) {
    return unsupportedEnho({
      original,
      repository,
      sourceTransport,
      message:
        'Exact ENHO version history is outside the metadata-snapshot slice; rows with version or mixed component evidence fail closed.',
      packageName,
    });
  }

  const entry = metadataSnapshotEntry(
    objectIdentity(original, packageName),
    sourceTransport,
  );
  return [repositoryOwner(entry, original, repository, packageName)];
}
