import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { AdkObject } from '@abapify/adk';
import { getTypeForKind } from '@abapify/adk';
import type { ImportFileDigest } from '@abapify/adt-plugin';
import { getHandler, type SerializedFile } from './handlers';

function assertSerializedFilePath(
  fullPackageDir: string,
  filePath: string,
  serializedPath: string,
): void {
  const relativePath = relative(fullPackageDir, filePath);
  const invalidPath = [
    (path: string) => !path,
    (path: string) => isAbsolute(path),
    (path: string) => path === '..',
    (path: string) => path.startsWith(`..${sep}`),
  ].some((isInvalid) => isInvalid(relativePath));
  if (invalidPath) {
    throw new Error(`Invalid serialized file path: ${serializedPath}`);
  }
}

function digestWrittenFile(
  targetPath: string,
  filePath: string,
  content: string,
  encoding: BufferEncoding,
): ImportFileDigest {
  return {
    path: relative(targetPath, filePath).split(sep).join('/'),
    sha256: createHash('sha256').update(content, encoding).digest('hex'),
  };
}

function writeSerializedFiles(
  serializedFiles: SerializedFile[],
  fullPackageDir: string,
  targetPath: string,
  fileDigests?: ImportFileDigest[],
): string[] {
  const writtenFiles: string[] = [];
  for (const file of serializedFiles) {
    const filePath = join(fullPackageDir, file.path);
    assertSerializedFilePath(fullPackageDir, filePath, file.path);
    mkdirSync(dirname(filePath), { recursive: true });
    const encoding = file.encoding ?? 'utf8';
    writeFileSync(filePath, file.content, encoding);
    writtenFiles.push(filePath);
    fileDigests?.push(
      digestWrittenFile(targetPath, filePath, file.content, encoding),
    );
  }
  return writtenFiles;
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
    fileDigests?: ImportFileDigest[],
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

    return writeSerializedFiles(
      serializedFiles,
      fullPackageDir,
      targetPath,
      fileDigests,
    );
  }
}
