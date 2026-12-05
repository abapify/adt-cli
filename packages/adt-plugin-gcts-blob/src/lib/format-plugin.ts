/**
 * Honest `gcts-blob` FormatPlugin skeleton.
 *
 * This package currently proves only the `.asx.json` reader/path contract.
 * No object-type-specific database-blob serialization mapping has been
 * implemented, so the plugin exposes zero supported types and materialization
 * fails closed.
 */

import {
  FormatMaterializationError,
  type FormatPlugin,
} from '@abapify/adt-plugin';
import { parseGctsBlobPath } from './paths';

export const GCTS_BLOB_FORMAT_ID = 'gcts-blob';

export const gctsBlobFormatPlugin: FormatPlugin = {
  id: GCTS_BLOB_FORMAT_ID,
  description:
    'gCTS database-blob .asx.json contract reader — no serialization support yet',
  supportedTypes: Object.freeze([]),

  getHandler() {
    return undefined;
  },

  parseFilename(filename: string) {
    const parsed = parseGctsBlobPath(filename);
    if (!parsed) return undefined;
    return {
      name: parsed.objectName,
      type: parsed.objectType,
      ...(parsed.artifactKind === 'subobject'
        ? { suffix: `${parsed.artifactType} ${parsed.artifactName}` }
        : {}),
      extension: 'asx.json',
    };
  },

  async materialize() {
    throw new FormatMaterializationError(
      'FORMAT_MATERIALIZATION_UNSUPPORTED',
      'gcts-blob database-blob serialization is not implemented yet. ' +
        'This package currently provides only the evidence-backed .asx.json reader contract.',
    );
  },
};
