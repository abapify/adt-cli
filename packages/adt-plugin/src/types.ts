/**
 * ADT Plugin Types
 *
 * Core types for ADT plugin system.
 */

import type { AdkObject } from '@abapify/adk';

// ============================================
// Basic Types
// ============================================

/**
 * Primitive value accepted for format/plugin options.
 */
export type FormatOptionValue = string | number | boolean;

// ============================================
// Import Types (ADK → File System)
// ============================================

/**
 * Context for import operation
 *
 * The plugin is responsible for determining folder structure based on its format rules.
 * Plugin can use the provided resolver to load package hierarchy from SAP.
 */
export interface ImportContext {
  /**
   * Resolve full package path from root to the given package.
   * Uses ADK to load package → super package → etc until root.
   *
   * @param packageName - Package name to resolve
   * @returns Array of package names from root to current (e.g., ['ZROOT', 'ZROOT_CHILD', 'ZROOT_CHILD_SUB'])
   */
  resolvePackagePath(packageName: string): Promise<string[]>;

  /**
   * Format options provided explicitly by CLI invocation.
   * Interpreted by the selected format plugin.
   */
  formatOptions?: Readonly<Record<string, FormatOptionValue>>;

  /**
   * Format options loaded from configuration (e.g. adt.config.ts).
   * Interpreted by the selected format plugin.
   */
  configFormatOptions?: Readonly<Record<string, FormatOptionValue>>;
}

/**
 * Result of import operation
 */
export interface ImportResult {
  success: boolean;
  /**
   * Filesystem paths of the files written by the plugin.
   *
   * Absolute paths are preferred. Relative paths are interpreted with
   * normal process-cwd semantics (`path.resolve(entry)`); they are NOT
   * interpreted relative to the import output directory (`targetPath`).
   * Report the paths exactly as written — typically paths joined onto
   * `targetPath` as passed to the import call.
   */
  filesCreated: string[];
  errors?: string[];
}

/**
 * Result of a deletion operation (removing local files for a deleted object)
 */
export interface DeleteResult {
  success: boolean;
  /** Local file paths that were removed */
  filesRemoved: string[];
  errors?: string[];
}

// ============================================
// Export Types (File System → ADK)
// ============================================

/**
 * FileTree - Virtual file system abstraction for export
 *
 * Plugins receive this to iterate and read files without
 * direct dependency on Node.js fs module.
 */
export interface FileTree {
  /** Root path of the file tree */
  readonly root: string;

  /** Find files matching glob pattern */
  glob(pattern: string): Promise<string[]>;

  /** Read file contents as string */
  read(path: string): Promise<string>;

  /** Read file contents as buffer */
  readBuffer(path: string): Promise<Buffer>;

  /** Check if path exists */
  exists(path: string): Promise<boolean>;

  /** List directory contents */
  readdir(path: string): Promise<string[]>;
}

/**
 * Options passed to format plugin's export generator
 *
 * Provides the plugin with deployment context so it can resolve
 * format-specific concerns (e.g., abapGit folder logic → packageRef).
 */
export interface ExportOptions {
  /** Target root package on SAP (e.g., 'ZABAPGIT_EXAMPLES') */
  rootPackage?: string;

  /** ABAP language version override (e.g., '5' for ABAP Cloud) */
  abapLanguageVersion?: string;

  /** Format options provided explicitly by CLI invocation */
  formatOptions?: Readonly<Record<string, FormatOptionValue>>;

  /** Format options loaded from configuration (e.g. adt.config.ts) */
  configFormatOptions?: Readonly<Record<string, FormatOptionValue>>;
}

/**
 * Context for export operation (legacy - kept for compatibility)
 */
export interface ExportContext {
  /** Base directory containing the serialized files */
  sourceDir: string;
}

/**
 * Result of single object export operation (legacy)
 */
export interface ExportResult {
  success: boolean;
  object?: AdkObject;
  errors?: string[];
}

// ============================================
// Plugin Interface
// ============================================

/**
 * ADT Plugin interface - service-based structure
 *
 * Plugins provide format-specific serialization/deserialization
 * of ADK objects (e.g., abapGit format).
 *
 * @example
 * ```typescript
 * const plugin = createPlugin({
 *   name: 'myFormat',
 *   version: '1.0.0',
 *   description: 'My custom format',
 *
 *   registry: {
 *     isSupported: (type) => ['CLAS', 'INTF'].includes(type),
 *     getSupportedTypes: () => ['CLAS', 'INTF'],
 *   },
 *
 *   format: {
 *     import: async (object, targetPath, context) => {
 *       // Serialize object to files under targetPath; report the paths
 *       // exactly as written (absolute preferred, never targetPath-relative)
 *       return { success: true, filesCreated: [join(targetPath, 'file.xml')] };
 *     },
 *   },
 * });
 * ```
 */
export interface AdtPlugin {
  readonly name: string;
  readonly version: string;
  readonly description: string;

  /** Registry service - object type support */
  readonly registry: {
    /**
     * Check if object type is supported by this plugin
     */
    isSupported(type: string): boolean;

    /**
     * Get all supported object types
     */
    getSupportedTypes(): string[];
  };

  /** Format service - import/export operations */
  readonly format: {
    /**
     * Import ADK object to file system (SAP → Git)
     * Converts ADK object to serialized format files
     *
     * @param object - ADK object to serialize
     * @param targetPath - Base output directory
     * @param context - Import context (package path, etc.)
     */
    import(
      object: AdkObject,
      targetPath: string,
      context: ImportContext,
    ): Promise<ImportResult>;

    /**
     * Delete local files for an object that was marked for deletion in SAP.
     *
     * The plugin uses the same path-resolution rules as `import()` to locate
     * the files, then removes them from the file system.
     *
     * @param objectRef   - Lightweight object reference (type, name, pgmid)
     * @param targetPath  - Base output directory (same as used for import)
     * @param context     - Import context (package path resolver, format options)
     * @returns List of file paths removed, or empty if nothing was found
     */
    delete?(
      objectRef: { pgmid: string; type: string; name: string },
      targetPath: string,
      context: ImportContext,
    ): Promise<DeleteResult>;

    /**
     * Export from file system to ADK objects (Git → SAP)
     * Generator that yields ADK objects ready to be saved to SAP.
     *
     * Plugin is responsible for:
     * - Iterating files in its format (*.abap, *.xml, etc.)
     * - Parsing each file into ADK object
     * - Resolving format-specific concerns (e.g., packageRef from folder logic)
     * - Yielding ADK objects (does NOT save to SAP)
     *
     * @param fileTree - Virtual file system to read from
     * @param client - ADT client for creating ADK objects
     * @param options - Export options (root package, language version, etc.)
     * @yields ADK objects ready to be saved
     */
    export?(
      fileTree: FileTree,
      client: unknown,
      options?: ExportOptions,
    ): AsyncGenerator<AdkObject>;
  };

  /** Lifecycle hooks */
  readonly hooks?: {
    /** Called after all objects have been imported */
    afterImport?(targetPath: string): Promise<void>;

    /** Called before export starts */
    beforeExport?(sourcePath: string): Promise<void>;
  };
}

// ============================================
// Plugin Definition (for createPlugin)
// ============================================

/**
 * Plugin definition passed to createPlugin factory
 * Same as AdtPlugin but allows partial hooks
 */
export type AdtPluginDefinition = AdtPlugin;
