import type {
  TransportSourceManifestEntry,
  TransportSourceManifestObject,
} from './transport-source-manifest';

/** Typed fail-closed ENHO entry for evidence or exact-history boundaries. */
export function unsupportedEnhoEntry(
  object: TransportSourceManifestObject,
  sourceTransport: string,
  message: string,
): TransportSourceManifestEntry {
  return {
    object,
    component: { id: 'object' },
    sourceTransport,
    changeKind: 'unsupported',
    exact: false,
    diagnostic: { code: 'OBJECT_TYPE_UNSUPPORTED', message },
  };
}
