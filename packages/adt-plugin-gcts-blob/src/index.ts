/**
 * @abapify/adt-plugin-gcts-blob
 *
 * Evidence-backed reader contract for gCTS database-blob `.asx.json` files.
 * This package intentionally does not self-register or claim serialization
 * support yet.
 */

export {
  GctsAsxParseError,
  gctsAsxEnvelopeSchema,
  parseGctsAsxJson,
} from './lib/asx-json';
export type {
  GctsAsxEnvelope,
  GctsAsxParseErrorCode,
  GctsAsxRow,
  GctsAsxTableEntry,
} from './lib/asx-json';

export { parseGctsBlobPath, parseGctsNametabPath } from './lib/paths';
export type { ParsedGctsBlobPath, ParsedGctsNametabPath } from './lib/paths';

export { GCTS_BLOB_FORMAT_ID, gctsBlobFormatPlugin } from './lib/format-plugin';
