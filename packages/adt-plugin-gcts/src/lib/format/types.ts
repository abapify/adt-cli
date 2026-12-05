/**
 * AFF format type definitions.
 *
 * This plugin targets the layout documented by the AFF project
 * (`SAP/abap-file-formats`): object-type subdirectory, JSON metadata, and
 * source files with AFF-specific extensions (`.abap`, `.acds`, ...).
 *
 * The legacy `gcts` id remains only as a compatibility alias for this AFF
 * serializer. It does not mean support for the database-blob `.asx.json`
 * layout observed in real gCTS repositories.
 */

/** Header common to every AFF/gCTS metadata JSON file. */
export interface GctsHeader {
  /** Legacy header version; current AFF schemas put formatVersion at the top level. */
  formatVersion?: string;
  /** Description of the object. */
  description?: string;
  /** Master language (ISO code, lowercase — e.g. `en`). */
  originalLanguage?: string;
  /** ABAP language version (e.g. `standard`, `cloudDevelopment`). */
  abapLanguageVersion?: string;
}

/**
 * Top-level shape of an AFF/gCTS metadata JSON file.
 *
 * Concrete handlers tighten this with per-type payload shapes.
 *
 * A format version is mandatory: either the current top-level `formatVersion`
 * or the legacy `header.formatVersion`.
 */
export type GctsMetadata<_TPayload extends object = object> =
  | {
      /** Current AFF format version. */
      formatVersion: string;
      /** Format header (mandatory on every file). */
      header: GctsHeader;
    }
  | {
      formatVersion?: string;
      /** Legacy form: the version lives in the header. */
      header: GctsHeader & { formatVersion: string };
    };

/** Convenience helper for concrete metadata shapes. */
export type WithHeader<TPayload extends object> = {
  header: GctsHeader;
} & TPayload;
