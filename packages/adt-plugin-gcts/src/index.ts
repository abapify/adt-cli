/**
 * @abapify/adt-plugin-gcts — AFF format plugin entry point.
 *
 * Importing this module self-registers the AFF plugin into the global
 * `FormatPlugin` registry so that `--format aff` becomes available
 * throughout the `adt` CLI; `--format gcts` remains a legacy alias.
 */

import { registerFormatPlugins } from '@abapify/adt-plugin';
import { affFormatPlugin, gctsFormatPlugin } from './lib/format/gcts-format';

// Canonical AFF identity plus the legacy `gcts` compatibility alias.
// Atomic registration avoids exposing AFF if the legacy alias id is already
// held by a different plugin instance.
registerFormatPlugins([affFormatPlugin, gctsFormatPlugin]);

// FormatPlugin — preferred public entry-point.
export { affFormatPlugin, gctsFormatPlugin } from './lib/format/gcts-format';

// AdtPlugin — needed for dynamic-import code paths in adt-cli.
export { gctsPlugin, GctsPlugin } from './lib/gcts-plugin';
export { gctsPlugin as default } from './lib/gcts-plugin';

// Handler utilities
export {
  getHandler,
  getSupportedTypes,
  isSupported,
  createHandler,
} from './lib/handlers/base';
export type {
  GctsHandler,
  GctsHandlerDefinition,
  GctsSourceEntry,
} from './lib/handlers/base';

// Filename utilities
export {
  gctsFilename,
  gctsSourceExt,
  parseGctsFilename,
  adtUriToGctsPath,
  sourceKey,
  splitSourceKey,
  LIMU_SUBTYPES,
  PACKAGE_FILENAME,
  METADATA_EXTENSION,
} from './lib/format/filename';

// AFF schema access + validation over the git_modules submodule
export {
  affRoot,
  listAffTypes,
  affVersions,
  latestAffVersion,
  affSchema,
  affBodyProps,
  affValidate,
  affExamples,
  schemaTargetForExample,
  readAffExample,
} from './lib/aff/schemas';
export type { AffRef } from './lib/aff/schemas';

// Generated typed AFF models — AffGenerated.{Type}V{n}.{RootInterface}
export * as AffGenerated from './schemas/generated';

// Type re-exports
export type { GctsMetadata, GctsHeader, WithHeader } from './lib/format/types';
export type {
  AdtPlugin,
  FormatPlugin,
  FormatHandler,
  SerializedFile,
} from '@abapify/adt-plugin';
