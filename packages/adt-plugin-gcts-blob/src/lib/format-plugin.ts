/**
 * Honest `gcts-blob` FormatPlugin skeleton.
 *
 * This package currently proves only the `.asx.json` reader/path contract.
 * No object-type-specific database-blob serialization mapping has been
 * implemented, so the plugin exposes zero supported types and materialization
 * fails closed. It intentionally does not implement `parseFilename`: the
 * generic format API receives only a basename, while blob ownership and
 * sub-object identity require the repository-relative path parsed by
 * `parseGctsBlobPath`.
 */

import {
  FormatMaterializationError,
  type FormatPlugin,
} from '@abapify/adt-plugin';

export const GCTS_BLOB_FORMAT_ID = 'gcts-blob';

export const gctsBlobFormatPlugin: FormatPlugin = {
  id: GCTS_BLOB_FORMAT_ID,
  description:
    'gCTS database-blob .asx.json contract reader — no serialization support yet',
  supportedTypes: Object.freeze([]),

  getHandler() {
    return undefined;
  },

  async materialize() {
    throw new FormatMaterializationError(
      'FORMAT_MATERIALIZATION_UNSUPPORTED',
      'gcts-blob database-blob serialization is not implemented yet. ' +
        'This package currently provides only the evidence-backed .asx.json reader contract.',
    );
  },
};
