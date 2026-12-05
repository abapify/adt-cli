/**
 * AFF upstream-example round-trip validation.
 *
 * The oracle is the pinned upstream `examples/` tree. Every root metadata
 * example is copied into an in-memory file tree together with the companion
 * files belonging to the same object, deserialized through the production
 * `deserialize()` generator into an ADK object, serialized again through the
 * registered AFF format handler, schema-validated, and compared recursively
 * against the upstream metadata fields. This is intentionally not a direct
 * `toMetadata(alreadyAffShapedInput)` test: construction goes through the
 * same file-tree → ADK staging path used by format export/check-in.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { FileTree, SerializedFile } from '@abapify/adt-plugin';
import type { AdtClient } from '@abapify/adk';
import { deserialize } from '../src/lib/deserializer';
import { affFormatPlugin } from '../src/lib/format/gcts-format';
import { parseGctsFilename } from '../src/lib/format/filename';
import {
  affValidate,
  readAffExample,
  schemaTargetForExample,
} from '../src/lib/aff/schemas';

export type AffExampleStatus = 'roundtrip' | 'lossy' | 'invalid';
export type AffTypeStatus = 'roundtrip' | 'partial' | 'failing' | 'unverified';

export interface AffExampleValidation {
  example: string;
  objectName: string;
  status: AffExampleStatus;
  schemaValid: boolean;
  schemaErrors: string[];
  metadataMismatches: string[];
  companionMismatches: string[];
  error?: string;
}

export interface AffTypeValidation {
  type: string;
  status: AffTypeStatus;
  total: number;
  passed: number;
  examples: AffExampleValidation[];
  failures: string[];
}

interface ExampleFile {
  path: string;
  content: string;
}

interface WalkLocation {
  dir: string;
  sub?: string;
}

interface TypeExamplesContext {
  type: string;
  examplesRoot: string;
}

interface ExampleContext extends TypeExamplesContext {
  metadataPath: string;
  allPaths: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function compareStrings(left: string, right: string): number {
  return left.localeCompare(right);
}

function walkFiles({ dir, sub = '' }: WalkLocation): string[] {
  if (!existsSync(dir)) return [];
  const location = sub ? join(dir, sub) : dir;
  // nosemgrep
  return readdirSync(location, { withFileTypes: true }).flatMap((entry) => {
    const rel = sub ? `${sub}/${entry.name}` : entry.name;
    return entry.isDirectory() ? walkFiles({ dir, sub: rel }) : [rel];
  });
}

/** In-memory FileTree for the exact glob shapes used by `deserialize()`. */
function memoryFileTree(files: ReadonlyMap<string, string>): FileTree {
  return {
    root: 'memory://aff-roundtrip',
    glob(pattern: string): Promise<string[]> {
      const match = /^\*\*\/\*\.([a-zA-Z0-9]+)$/.exec(pattern);
      if (!match) {
        return Promise.reject(
          new Error(`Unsupported AFF validation glob: ${pattern}`),
        );
      }
      const suffix = `.${match[1]}`;
      return Promise.resolve(
        [...files.keys()]
          .filter((path) => path.endsWith(suffix))
          .sort(compareStrings),
      );
    },
    read(path: string): Promise<string> {
      const content = files.get(path);
      if (content === undefined) {
        return Promise.reject(new Error(`Missing in-memory file: ${path}`));
      }
      return Promise.resolve(content);
    },
    readBuffer(path: string): Promise<Buffer> {
      return this.read(path).then((content) => Buffer.from(content, 'utf8'));
    },
    exists(path: string): Promise<boolean> {
      return Promise.resolve(files.has(path));
    },
    readdir(): Promise<string[]> {
      return Promise.resolve([...files.keys()].sort(compareStrings));
    },
  };
}

function parseJson(raw: string): unknown {
  return JSON.parse(raw) as unknown;
}

function arrayMismatches(
  expected: unknown[],
  actual: unknown,
  path: string,
): string[] {
  if (!Array.isArray(actual)) return [`${path}: expected array`];
  if (actual.length < expected.length) {
    return [
      `${path}: expected at least ${expected.length} entries, got ${actual.length}`,
    ];
  }
  return expected.flatMap((value, index) =>
    metadataMismatches(value, actual[index], `${path}[${index}]`),
  );
}

function objectMismatches(
  expected: Record<string, unknown>,
  actual: unknown,
  path: string,
): string[] {
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) {
    return [`${path}: expected object`];
  }
  const actualRecord = actual as Record<string, unknown>;
  return Object.entries(expected).flatMap(([key, value]) => {
    // Every AFF schema declares `standard` as the default ABAP language
    // version. The serializers intentionally omit that default, so an
    // omitted field is schema-equivalent rather than data loss.
    if (
      path === '$.header' &&
      key === 'abapLanguageVersion' &&
      value === 'standard' &&
      actualRecord[key] === undefined
    ) {
      return [];
    }
    return metadataMismatches(value, actualRecord[key], `${path}.${key}`);
  });
}

/** Recursive subset comparison: every upstream field/value must survive. */
function metadataMismatches(
  reference: unknown,
  candidate: unknown,
  path = '$',
): string[] {
  if (Array.isArray(reference)) {
    return arrayMismatches(reference, candidate, path);
  }
  if (reference && typeof reference === 'object') {
    return objectMismatches(
      reference as Record<string, unknown>,
      candidate,
      path,
    );
  }
  return Object.is(reference, candidate)
    ? []
    : [
        `${path}: expected ${JSON.stringify(reference)}, got ${JSON.stringify(candidate)}`,
      ];
}

function valuesEqual(expected: unknown, actual: unknown): boolean {
  return (
    metadataMismatches(expected, actual).length === 0 &&
    metadataMismatches(actual, expected).length === 0
  );
}

function compareCompanion(
  expected: ExampleFile,
  emitted: SerializedFile | undefined,
): string[] {
  const name = basename(expected.path);
  if (!emitted) return [`${name}: missing after round-trip`];
  if (name.endsWith('.json')) {
    try {
      return valuesEqual(
        parseJson(expected.content),
        parseJson(emitted.content),
      )
        ? []
        : [`${name}: JSON content differs after round-trip`];
    } catch (error) {
      return [`${name}: invalid JSON comparison input: ${errorMessage(error)}`];
    }
  }
  return emitted.content === expected.content
    ? []
    : [`${name}: content differs after round-trip`];
}

function splitExamples({ type, examplesRoot }: TypeExamplesContext): {
  metadata: string[];
  companions: string[];
} {
  const metadata: string[] = [];
  const companions: string[] = [];
  for (const rel of walkFiles({ dir: examplesRoot })) {
    if (!rel.toLowerCase().endsWith('.json')) {
      companions.push(rel);
      continue;
    }
    try {
      const target = schemaTargetForExample(
        { type },
        rel,
        readAffExample({ type }, rel),
      );
      if (target.companion || target.type !== type) companions.push(rel);
      else metadata.push(rel);
    } catch {
      metadata.push(rel);
    }
  }
  metadata.sort(compareStrings);
  companions.sort(compareStrings);
  return { metadata, companions };
}

function parsedObjectName(path: string): string | undefined {
  return parseGctsFilename(basename(path))?.name.toLowerCase();
}

/** Companion files belong to the object whose parsed root name matches. */
function filesForObject({
  allPaths,
  examplesRoot,
  metadataPath,
}: ExampleContext): ExampleFile[] {
  const objectName = parsedObjectName(metadataPath);
  if (!objectName) return [];
  return allPaths
    .filter((path) => parsedObjectName(path) === objectName)
    .map((path) => ({
      path,
      // nosemgrep
      content: readFileSync(join(examplesRoot, path), 'utf8'),
    }));
}

function emittedByBasename(
  files: SerializedFile[],
): ReadonlyMap<string, SerializedFile> {
  return new Map(files.map((file) => [basename(file.path), file]));
}

async function validateOneExample(
  context: ExampleContext,
): Promise<AffExampleValidation> {
  const { type, metadataPath } = context;
  const objectName = parsedObjectName(metadataPath) ?? metadataPath;
  const objectFiles = filesForObject(context);
  const fileMap = new Map(objectFiles.map((file) => [file.path, file.content]));
  const result: AffExampleValidation = {
    example: metadataPath,
    objectName,
    status: 'invalid',
    schemaValid: false,
    schemaErrors: [],
    metadataMismatches: [],
    companionMismatches: [],
  };

  try {
    const objects = [];
    // The inert client is intentional: construction and serialization must
    // use hydrated/staged data only. A lazy ADT read would fail here and is
    // therefore reported as a round-trip defect instead of hidden.
    for await (const object of deserialize(
      memoryFileTree(fileMap),
      {} as AdtClient,
    )) {
      objects.push(object);
    }
    if (objects.length !== 1) {
      result.error = `deserialize produced ${objects.length} objects (expected 1)`;
      return result;
    }

    const handler = affFormatPlugin.getHandler(type);
    if (!handler) {
      result.error = `no registered AFF handler for ${type}`;
      return result;
    }
    const emitted = await handler.serialize(objects[0]);
    const expectedMetadataName = basename(metadataPath);
    const emittedMetadata =
      emittedByBasename(emitted).get(expectedMetadataName);
    if (!emittedMetadata) {
      result.error = `missing emitted metadata file ${expectedMetadataName}`;
      return result;
    }

    const expectedMetadata = readAffExample({ type }, metadataPath);
    const actualMetadata = parseJson(emittedMetadata.content);
    const declaredVersion = (actualMetadata as { formatVersion?: unknown })
      .formatVersion;
    const version =
      typeof declaredVersion === 'string' || typeof declaredVersion === 'number'
        ? Number(declaredVersion)
        : undefined;
    const validation = affValidate(
      {
        type,
        version:
          version !== undefined && !Number.isNaN(version) ? version : undefined,
      },
      actualMetadata,
    );
    result.schemaValid = validation.valid;
    result.schemaErrors = validation.errors;
    result.metadataMismatches = metadataMismatches(
      expectedMetadata,
      actualMetadata,
    );

    const companions = objectFiles.filter((file) => file.path !== metadataPath);
    const byName = emittedByBasename(emitted);
    result.companionMismatches = companions.flatMap((companion) =>
      compareCompanion(companion, byName.get(basename(companion.path))),
    );

    const lossless =
      result.metadataMismatches.length === 0 &&
      result.companionMismatches.length === 0;
    if (result.schemaValid && lossless) result.status = 'roundtrip';
    else if (result.schemaValid) result.status = 'lossy';
    return result;
  } catch (error) {
    result.error = errorMessage(error);
    return result;
  }
}

/** Sequential mapping keeps validation memory bounded without `await` inside loops. */
function mapSequentially<T, R>(
  items: readonly T[],
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  return items
    .reduce(
      (chain, item, index) =>
        chain.then(async () => {
          results[index] = await mapper(item);
        }),
      Promise.resolve(),
    )
    .then(() => results);
}

/** Validate every upstream root metadata example for one AFF type. */
export async function validateAffType(
  context: TypeExamplesContext,
): Promise<AffTypeValidation> {
  const inventory = splitExamples(context);
  const allPaths = [...inventory.metadata, ...inventory.companions];
  const examples = await mapSequentially(inventory.metadata, (metadataPath) =>
    validateOneExample({ ...context, metadataPath, allPaths }),
  );
  const passed = examples.filter(
    (example) => example.status === 'roundtrip',
  ).length;
  const schemaValidCount = examples.filter(
    (example) => example.schemaValid,
  ).length;
  let status: AffTypeStatus = 'failing';
  if (examples.length === 0) status = 'unverified';
  else if (passed === examples.length) status = 'roundtrip';
  else if (schemaValidCount > 0) status = 'partial';
  return {
    type: context.type,
    status,
    total: examples.length,
    passed,
    examples,
    failures: examples.flatMap((example) => {
      const details = [
        ...(example.error ? [example.error] : []),
        ...example.schemaErrors.map((error) => `schema: ${error}`),
        ...example.metadataMismatches,
        ...example.companionMismatches,
      ];
      return example.status === 'roundtrip'
        ? []
        : [`${example.example}: ${details[0] ?? example.status}`];
    }),
  };
}

/** Validate all requested AFF types and preserve the input-type ordering. */
export async function validateAffTypes(
  contexts: TypeExamplesContext[],
): Promise<Map<string, AffTypeValidation>> {
  const validations = await mapSequentially(
    contexts,
    async (context) => [context.type, await validateAffType(context)] as const,
  );
  return new Map(validations);
}
