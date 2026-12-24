import {
  createPlugin,
  type AdtPlugin,
  type ImportContext,
  type DeleteResult,
} from '@abapify/adt-plugin';
import { isDmeeObjectType, type AdtClient, type AdkObject } from '@abapify/adk';
import { AbapGitSerializationError, AbapGitSerializer } from './serializer';
import { getSupportedTypes, isSupported } from './handlers';
import { deserialize } from './deserializer';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  readdirSync,
} from 'node:fs';
import { join, relative, basename, resolve, sep, isAbsolute } from 'node:path';

import {
  type FolderLogic,
  parseFolderLogic,
  parseFolderLogicFromAbapGitXml,
  calculatePackageDir,
  generateAbapGitXml,
  resolvePackageFromDir,
  parseAbapGitMetadata,
} from './folder-logic';
import {
  decodeAbapGitObjectName,
  decodeAffObjectName,
} from './filename-parser';

const serializer = new AbapGitSerializer();

// Keep each output's folder logic until its afterImport hook runs.
const folderLogicByTarget = new Map<string, FolderLogic>();

/**
 * Recursively collect all file paths under a directory.
 */
function walkDir(dir: string, results: string[] = []): string[] {
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(full, results);
    } else {
      results.push(full);
    }
  }
  return results;
}

function getObjectFilePrefix(filePath: string): string | undefined {
  const fname = basename(filePath).toLowerCase();
  const first = fname.indexOf('.');
  if (first === -1) return undefined;
  const second = fname.indexOf('.', first + 1);
  if (second === -1) return undefined;
  // Decode the same name bytes `parseAbapGitFilename` decodes so the
  // `%20`-escaped SUSH and SICF filenames and both namespace forms
  // (`#ns#name` legacy, `(ns)name` AFF) index under their real object names.
  const type = fname.substring(first + 1, second);
  const name = decodeAbapGitObjectName(
    decodeAffObjectName(fname.substring(0, first)),
    type,
  );
  return `${name}.${type}.`;
}

/**
 * Lazy per-srcDir file index.
 *
 * Maps srcDir → (prefix → [absolute file paths]), where prefix is
 * `${name}.${type}.` in lower-case. Reused between plugin writes so a
 * deletion batch avoids repeating the O(repo-size) directory walk for
 * every deleted object. Successful writes update a built index; failures
 * invalidate it because serialization may have left partial files.
 */
const srcDirIndexCache = new Map<string, Map<string, string[]>>();

function getOrBuildSrcIndex(srcDir: string): Map<string, string[]> {
  const cached = srcDirIndexCache.get(srcDir);
  if (cached) return cached;

  const index = new Map<string, string[]>();
  for (const filePath of walkDir(srcDir)) {
    const key = getObjectFilePrefix(filePath);
    if (!key) continue;
    const bucket = index.get(key);
    if (bucket) {
      bucket.push(filePath);
    } else {
      index.set(key, [filePath]);
    }
  }
  srcDirIndexCache.set(srcDir, index);
  return index;
}

function isWithinDirectory(dir: string, absolutePath: string): boolean {
  const relativePath = relative(dir, absolutePath);
  return (
    relativePath.length > 0 &&
    !isAbsolute(relativePath) &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`)
  );
}

function addPathToSrcIndex(
  index: Map<string, string[]>,
  key: string,
  absolutePath: string,
): void {
  const paths = index.get(key) ?? [];
  if (!paths.includes(absolutePath)) paths.push(absolutePath);
  index.set(key, paths);
}

function addFileToBuiltSrcIndex(
  srcDir: string,
  index: Map<string, string[]>,
  filePath: string,
): boolean {
  const absolutePath = resolve(filePath);
  if (!isWithinDirectory(srcDir, absolutePath)) return false;

  const key = getObjectFilePrefix(absolutePath);
  if (key) addPathToSrcIndex(index, key, absolutePath);
  return true;
}

function addFilesToBuiltSrcIndex(srcDir: string, files: string[]): void {
  const index = srcDirIndexCache.get(srcDir);
  if (!index) return;

  const hasOutOfSrcFile = files.some(
    (filePath) => !addFileToBuiltSrcIndex(srcDir, index, filePath),
  );
  if (hasOutOfSrcFile) {
    // A successful serializer should only write below src. If it returns an
    // unexpected path, discard the cache so the next lookup rebuilds safely.
    srcDirIndexCache.delete(srcDir);
  }
}

/**
 * Find all abapGit files for a given object name and type.
 *
 * abapGit naming convention: `{name}.{type}[.suffix].{ext}`
 * e.g. `zcl_foo.clas.xml`, `zcl_foo.clas.locals_def.abap`
 *
 * Matching is done on the filename base: `{name}.{type}.`.  SAP ABAP object
 * names and types **never contain a dot**, so the prefix is unambiguous —
 * `ztabl_del.tabl.` cannot accidentally match `ztabl_del_ext.tabl.xml`
 * because the separator after `ztabl_del` in the prefix is `.` while the
 * other file has `_ext.`.
 *
 * Uses a lazy per-srcDir index so the directory tree is walked at most once
 * per deletion batch rather than once per object.
 */
function findObjectFiles(srcDir: string, name: string, type: string): string[] {
  const prefix = `${name.toLowerCase()}.${type.toLowerCase()}.`;
  return getOrBuildSrcIndex(srcDir).get(prefix) ?? [];
}

function readFolderLogicFromExistingRepo(
  targetPath: string,
): FolderLogic | undefined {
  const abapgitXmlPath = join(targetPath, '.abapgit.xml');
  if (!existsSync(abapgitXmlPath)) {
    return undefined;
  }

  try {
    const xmlContent = readFileSync(abapgitXmlPath, 'utf-8');
    return parseFolderLogicFromAbapGitXml(xmlContent);
  } catch {
    return undefined;
  }
}

function resolveFolderLogic(
  context: ImportContext,
  targetPath: string,
): FolderLogic {
  const cliFolderLogic = parseFolderLogic(context.formatOptions?.folderLogic);
  if (cliFolderLogic) {
    return cliFolderLogic;
  }

  const existingRepoFolderLogic = readFolderLogicFromExistingRepo(targetPath);
  if (existingRepoFolderLogic) {
    return existingRepoFolderLogic;
  }

  const configuredFolderLogic = parseFolderLogic(
    context.configFormatOptions?.folderLogic,
  );
  if (configuredFolderLogic) {
    return configuredFolderLogic;
  }

  return 'prefix';
}

function partialSerializationFiles(error: unknown): string[] {
  return error instanceof AbapGitSerializationError
    ? [...error.writtenFiles]
    : [];
}

/**
 * Resolve the package path for an imported object.
 *
 * R3TR/DMEE format trees are non-TADIR workbench objects: they carry no
 * package, so there is nothing to resolve and the tree materializes flat at
 * `src/<name>.dmee.xml`. That flat path is the single canonical layout
 * post-fix; existing snapshot commits that still hold the nested
 * `src/<name>/<name>.dmee.xml` duplicate are migrated separately.
 *
 * Every other object keeps the established behaviour: DEVC objects use
 * their own name as the package, everything else falls back to the object's
 * package, then its name, then `ROOT`.
 */
async function resolveImportPackagePath(
  object: AdkObject,
  resolvePackagePath: (packageName: string) => Promise<string[]>,
): Promise<string[]> {
  const objectPackage = (object as unknown as { package?: string }).package;
  if (
    !object.type?.startsWith('DEVC') &&
    !objectPackage?.trim() &&
    isDmeeObjectType(object.type ?? '')
  ) {
    return [];
  }
  const objPackage = object.type?.startsWith('DEVC')
    ? object.name
    : objectPackage || object.name || 'ROOT';
  return resolvePackagePath(objPackage);
}

/**
 * abapGit Plugin
 *
 * Provides import/export of ADK objects to abapGit repository format.
 */
export const abapGitPlugin: AdtPlugin = createPlugin({
  name: 'abapGit',
  version: '1.0.0',
  description: 'abapGit format plugin for ADK objects',

  // Registry service
  registry: {
    isSupported,
    getSupportedTypes,
  },

  // Format service
  format: {
    async import(object, targetPath, context) {
      let serializationCompleted = false;
      try {
        // Resolve the package path. Packageless DMEE format trees skip the
        // resolver entirely and materialize flat at `src/<name>.dmee.xml`.
        const packagePath = await resolveImportPackagePath(
          object,
          (packageName) => context.resolvePackagePath(packageName),
        );

        // Resolve folder logic with precedence:
        // 1) CLI format options
        // 2) Existing .abapgit.xml in target repository
        // 3) adt.config.ts format options
        // 4) Plugin default
        const folderLogic = resolveFolderLogic(context, targetPath);

        // Store for afterImport hook
        folderLogicByTarget.set(resolve(targetPath), folderLogic);

        // Calculate package directory based on folder logic
        const packageDir = calculatePackageDir(packagePath, folderLogic);

        // Delegate to serializer which handles lazy loading
        const files = await serializer.serializeObjectPublic(
          object,
          targetPath,
          packageDir,
        );
        addFilesToBuiltSrcIndex(resolve(targetPath, 'src'), files);
        serializationCompleted = true;

        return {
          success: true,
          filesCreated: files,
        };
      } catch (error) {
        return {
          success: false,
          filesCreated: partialSerializationFiles(error),
          errors: [error instanceof Error ? error.message : String(error)],
        };
      } finally {
        if (!serializationCompleted) {
          // Serialization can write some files before reporting an error.
          srcDirIndexCache.delete(resolve(targetPath, 'src'));
        }
      }
    },

    /**
     * Export abapGit files to SAP
     *
     * Reads abapGit format files from FileTree and yields AdkObject instances.
     * True generator - streams objects one at a time for memory efficiency.
     *
     * @param fileTree - Virtual file system abstraction
     * @param client - ADT client for creating ADK objects
     */
    export: (fileTree, client, options?) =>
      deserialize(fileTree, client as AdtClient, options),

    /**
     * Delete local abapGit files for an object marked for deletion in SAP.
     *
     * Searches the `<targetPath>/src/` directory tree for files matching
     * the abapGit naming pattern `{name}.{type}[.suffix].{ext}` and removes
     * each one.
     *
     * Known limitation: if the object never made it into the repository (e.g.
     * PROG deletions without obj_func=D), no files are present and nothing
     * happens. This is expected behavior.
     */
    delete(
      objectRef: { pgmid: string; type: string; name: string },
      targetPath: string,
      _context: ImportContext,
    ): Promise<DeleteResult> {
      try {
        const srcDir = resolve(targetPath, 'src');
        const matchedFiles = findObjectFiles(
          srcDir,
          objectRef.name,
          objectRef.type,
        );

        const filesRemoved: string[] = [];
        const errors: string[] = [];
        for (const filePath of matchedFiles) {
          try {
            unlinkSync(filePath);
            filesRemoved.push(relative(targetPath, filePath));
          } catch (error) {
            const unlinkError = error as NodeJS.ErrnoException;
            if (unlinkError.code === 'ENOENT') {
              // File is already gone, treat as success because the desired end state is reached.
              filesRemoved.push(relative(targetPath, filePath));
              continue;
            }

            errors.push(
              error instanceof Error
                ? `Failed to delete ${relative(targetPath, filePath)}: ${error.message}`
                : `Failed to delete ${relative(targetPath, filePath)}: ${String(error)}`,
            );
          }
        }

        srcDirIndexCache.get(srcDir)?.set(
          `${objectRef.name.toLowerCase()}.${objectRef.type.toLowerCase()}.`,
          matchedFiles.filter((filePath) => existsSync(filePath)),
        );

        return Promise.resolve({
          success: errors.length === 0,
          filesRemoved,
          ...(errors.length > 0 ? { errors } : {}),
        });
      } catch (error) {
        return Promise.resolve({
          success: false,
          filesRemoved: [],
          errors: [error instanceof Error ? error.message : String(error)],
        });
      }
    },
  },

  // Lifecycle hooks
  hooks: {
    afterImport(targetPath) {
      const target = resolve(targetPath);
      const folderLogic =
        folderLogicByTarget.get(target) ??
        readFolderLogicFromExistingRepo(targetPath) ??
        'prefix';
      try {
        mkdirSync(targetPath, { recursive: true });
        const abapgitXmlPath = join(targetPath, '.abapgit.xml');
        writeFileSync(abapgitXmlPath, generateAbapGitXml(folderLogic), 'utf-8');
      } finally {
        folderLogicByTarget.delete(target);
        srcDirIndexCache.delete(resolve(targetPath, 'src'));
      }
      return Promise.resolve();
    },
  },
});

export const __testing = {
  calculatePackageDir,
  generateAbapGitXml,
  parseFolderLogic,
  parseFolderLogicFromAbapGitXml,
  readFolderLogicFromExistingRepo,
  resolveFolderLogic,
  resolvePackageFromDir,
  parseAbapGitMetadata,
};

// Export for named imports
export { abapGitPlugin as AbapGitPlugin };

// Export for default import (dynamic loading)
export default abapGitPlugin;
