/**
 * AFF FormatPlugin with a legacy `gcts` compatibility alias.
 *
 * Thin adapter that plugs the AFF handler registry into the generic
 * `FormatPlugin` contract defined by `@abapify/adt-plugin`. External
 * consumers interact with this plugin through the registry only — they look
 * it up with `getFormatPlugin('aff')` (canonical) or `getFormatPlugin('gcts')`
 * (legacy alias) and never import this package directly.
 *
 * Registration happens as a side-effect of importing
 * `@abapify/adt-plugin-gcts` (`src/index.ts`).
 */

import type { FormatPlugin, FormatHandler } from '@abapify/adt-plugin';
import { getHandler, getSupportedTypes } from '../handlers/base';
import '../handlers/objects';
import { parseGctsFilename } from './filename';

function createAffFormatPlugin(
  id: 'aff' | 'gcts',
  description: string,
): FormatPlugin {
  return {
    id,
    description,

    get supportedTypes(): ReadonlyArray<string> {
      return getSupportedTypes();
    },

    getHandler(type: string): FormatHandler | undefined {
      return getHandler(type) as unknown as FormatHandler | undefined;
    },

    parseFilename(filename: string) {
      return parseGctsFilename(filename);
    },
  };
}

/** Canonical AFF serializer identity. */
export const affFormatPlugin: FormatPlugin = createAffFormatPlugin(
  'aff',
  'SAP AFF (abap-file-formats) serialization — JSON metadata + .abap/.acds sources',
);

/**
 * Legacy compatibility alias. Despite the historical id, this still resolves
 * to the AFF serializer; it is not the database-blob `.asx.json` layout
 * observed in real gCTS repositories.
 */
export const gctsFormatPlugin: FormatPlugin = createAffFormatPlugin(
  'gcts',
  'Legacy alias for SAP AFF serialization — not database-blob gCTS layout',
);

export default gctsFormatPlugin;
