import { closeSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { AdkObject } from '@abapify/adk';
import { getTypeForKind } from '@abapify/adk';
import { getHandler, type SerializedFile } from './handlers';

/** Serialization failure after zero or more output files were written. */
export class AbapGitSerializationError extends Error {
  readonly writtenFiles: readonly string[];

  constructor(
    message: string,
    writtenFiles: readonly string[],
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'AbapGitSerializationError';
    this.writtenFiles = [...writtenFiles];
  }
}

class AbapGitPartialFileWriteError extends Error {
  constructor(
    readonly filePath: string,
    cause: unknown,
  ) {
    const causeMessage = cause instanceof Error ? cause.message : String(cause);
    super(`Failed while writing serialized file ${filePath}: ${causeMessage}`, {
      cause,
    });
    this.name = 'AbapGitPartialFileWriteError';
  }
}

function filesWithPartialWrite(
  writtenFiles: readonly string[],
  error: unknown,
): readonly string[] {
  if (
    error instanceof AbapGitPartialFileWriteError &&
    !writtenFiles.includes(error.filePath)
  ) {
    return [...writtenFiles, error.filePath];
  }
  return writtenFiles;
}

const invalidRelativePathShapes: readonly ((path: string) => boolean)[] = [
  (path) => path.length === 0,
  (path) => isAbsolute(path),
  (path) => path === '..',
  (path) => path.startsWith(`..${sep}`),
];

function writeAndCloseSerializedFile(fd: number, file: SerializedFile): void {
  let failure: unknown;
  let failed = false;
  try {
    writeFileSync(fd, file.content, file.encoding ?? 'utf8');
  } catch (error) {
    failure = error;
    failed = true;
  }
  try {
    closeSync(fd);
  } catch (error) {
    if (!failed) {
      failure = error;
      failed = true;
    }
  }
  if (failed) throw failure;
}

function writeSerializedFile(
  fullPackageDir: string,
  file: SerializedFile,
): string {
  const filePath = join(fullPackageDir, file.path);
  const relativePath = relative(fullPackageDir, filePath);
  if (invalidRelativePathShapes.some((isInvalid) => isInvalid(relativePath))) {
    throw new Error(`Invalid serialized file path: ${file.path}`);
  }
  mkdirSync(dirname(filePath), { recursive: true });
  const fd = openSync(filePath, 'w');
  try {
    writeAndCloseSerializedFile(fd, file);
  } catch (error) {
    throw new AbapGitPartialFileWriteError(filePath, error);
  }
  return filePath;
}

/**
 * Serialize ADK objects to abapGit format
 *
 * This class uses the handler registry to delegate serialization
 * to type-specific handlers.
 */
export class AbapGitSerializer {
  /**
   * Serialize a single object (called by plugin API)
   */
  async serializeObjectPublic(
    obj: AdkObject,
    targetPath: string,
    packageDir: string,
  ): Promise<string[]> {
    const fullPackageDir = join(targetPath, 'src', packageDir);
    mkdirSync(fullPackageDir, { recursive: true });

    // Get object type from ADK kind mapping
    const objectType = getTypeForKind(obj.kind) ?? obj.type;
    const handler = getHandler(objectType);

    if (!handler) {
      throw new Error(
        `No handler available for object type: ${objectType} (kind: ${obj.kind})`,
      );
    }

    // Serialize using handler
    const serializedFiles = await handler.serialize(obj);

    // Write files to disk. If a later write fails, preserve evidence of the
    // files whose writes completed so callers can report or clean up partial
    // output instead of treating the object as entirely unwritten.
    const writtenFiles: string[] = [];
    try {
      for (const file of serializedFiles) {
        writtenFiles.push(writeSerializedFile(fullPackageDir, file));
      }
    } catch (error) {
      const causeMessage =
        error instanceof Error ? error.message : String(error);
      const partialFiles = filesWithPartialWrite(writtenFiles, error);
      throw new AbapGitSerializationError(
        `Failed to serialize ${obj.type} after writing ${partialFiles.length} file(s): ${causeMessage}`,
        partialFiles,
        { cause: error },
      );
    }

    return writtenFiles;
  }
}
