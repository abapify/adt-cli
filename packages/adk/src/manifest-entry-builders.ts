import type {
  TransportSourceDiagnostic,
  TransportSourceManifestComponent,
  TransportSourceManifestEntry,
  TransportSourceManifestObject,
} from './transport-source-manifest';

export function unavailableEntry(
  object: TransportSourceManifestObject,
  component: TransportSourceManifestComponent,
  sourceTransport: string,
  changeKind: 'unsupported' | 'failed' | 'ambiguous',
  diagnostic: TransportSourceDiagnostic,
): TransportSourceManifestEntry {
  return {
    object,
    component,
    sourceTransport,
    changeKind,
    exact: false,
    diagnostic,
  };
}

export function metadataSnapshotEntry(
  object: TransportSourceManifestObject,
  sourceTransport: string,
): TransportSourceManifestEntry {
  return {
    object,
    component: { id: 'metadata' },
    sourceTransport,
    changeKind: 'metadata-snapshot',
    exact: false,
    diagnostic: {
      code: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      message:
        'The object exposes no immutable source versions; only active head metadata can be materialized as an inexact snapshot.',
    },
  };
}

export function deletedMetadataEntry(
  object: TransportSourceManifestObject,
  sourceTransport: string,
): TransportSourceManifestEntry {
  return unavailableEntry(
    object,
    { id: 'object' },
    sourceTransport,
    'unsupported',
    {
      code: 'DELETED_SOURCE_BASE_UNAVAILABLE',
      message:
        'The deleted metadata-only object has no recoverable historical source.',
    },
  );
}

/** Typed fail-closed ENHO entry for evidence or exact-history boundaries. */
export function unsupportedEnhoEntry(
  object: TransportSourceManifestObject,
  sourceTransport: string,
  message: string,
): TransportSourceManifestEntry {
  return unavailableEntry(
    object,
    { id: 'object' },
    sourceTransport,
    'unsupported',
    { code: 'ENHO_SUBTYPE_UNSUPPORTED', message },
  );
}
