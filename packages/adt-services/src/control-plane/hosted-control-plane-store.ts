/**
 * Atomic bounded local JSON-file reference persistence.
 *
 * Exact boundary: writes are serialized only within this service process. No
 * cross-process lock, multi-writer safety, fsync/power-loss durability, or
 * distributed authority is claimed.
 */

import { randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  openSync,
  readSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { dirname, isAbsolute, sep } from 'node:path';
import { TextDecoder } from 'node:util';
import {
  canonicalizeControlPlaneJson,
  digestControlPlaneJson,
} from './canonical';
import {
  emptyHostedControlPlaneState,
  HOSTED_CONTROL_PLANE_STORE_SCHEMA_VERSION,
  hostedControlPlaneError,
  type HostedControlPlaneState,
} from './hosted-control-plane-types';
import {
  validateHostedControlPlaneState,
  validateHostedControlPlaneTenantMetadata,
} from './hosted-control-plane-validation';

const DEFAULT_MAX_BYTES = 1024 * 1024;
const MAX_STORE_BYTES = 16 * 1024 * 1024;
const MAX_STORE_PATH_BYTES = 1024;

function noFollowFlag(): number {
  return 'O_NOFOLLOW' in constants ? constants.O_NOFOLLOW : 0;
}

function assertRegularFile(fd: number): void {
  if (!fstatSync(fd).isFile()) {
    hostedControlPlaneError(
      'HOSTED_STORE_CORRUPT',
      'hosted control-plane store path is not a regular file',
    );
  }
}

function closeBestEffort(fd: number): void {
  try {
    closeSync(fd);
  } catch {
    // Resource cleanup must not rewrite the already determined operation result.
  }
}

function writeAll(fd: number, text: string): void {
  const bytes = Buffer.from(text, 'utf8');
  let offset = 0;
  while (offset < bytes.length) {
    const written = writeSync(fd, bytes, offset, bytes.length - offset);
    if (written === 0) {
      hostedControlPlaneError(
        'HOSTED_STORE_CORRUPT',
        'hosted control-plane store write made no progress',
      );
    }
    offset += written;
  }
}

function missingFileError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (!('code' in error)) return false;
  return error.code === 'ENOENT';
}

function readAll(fd: number, size: number): Buffer {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const read = readSync(fd, bytes, offset, size - offset, null);
    if (read === 0) break;
    offset += read;
  }
  return bytes.subarray(0, offset);
}

function decodeStoreBytes(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    hostedControlPlaneError(
      'HOSTED_STORE_CORRUPT',
      'hosted control-plane store is not valid UTF-8',
    );
  }
}

interface HostedControlPlaneStoreDocument {
  readonly schemaVersion: typeof HOSTED_CONTROL_PLANE_STORE_SCHEMA_VERSION;
  readonly tenantId: string;
  readonly stateDigest: string;
  readonly state: HostedControlPlaneState;
}

export interface HostedControlPlaneStateStore {
  read(): Promise<HostedControlPlaneState>;
  write(state: HostedControlPlaneState): Promise<void>;
}

export interface HostedControlPlaneJsonFileStoreOptions {
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly maxBytes?: number;
}

function validMaxBytes(maxBytes: number | undefined): number {
  const bound = maxBytes ?? DEFAULT_MAX_BYTES;
  if (!Number.isSafeInteger(bound)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'hosted control-plane store byte bound must be a positive integer within the fixed maximum',
    );
  }
  if (bound < 1 || bound > MAX_STORE_BYTES) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'hosted control-plane store byte bound must be a positive integer within the fixed maximum',
    );
  }
  return bound;
}

function storeDocument(
  state: HostedControlPlaneState,
): HostedControlPlaneStoreDocument {
  return Object.freeze({
    schemaVersion: HOSTED_CONTROL_PLANE_STORE_SCHEMA_VERSION,
    tenantId: state.tenantId,
    stateDigest: digestControlPlaneJson(state),
    state,
  });
}

function parseStoreDocument(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    hostedControlPlaneError(
      'HOSTED_STORE_CORRUPT',
      'hosted control-plane store contains malformed JSON',
    );
  }
}

type RawStoreDocument = {
  schemaVersion?: unknown;
  tenantId?: unknown;
  stateDigest?: unknown;
  state?: unknown;
};

function assertStoreDocumentRecord(
  input: unknown,
): asserts input is RawStoreDocument {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    hostedControlPlaneError(
      'HOSTED_STORE_CORRUPT',
      'hosted control-plane store document is malformed',
    );
  }
}

function incompatibleStoreError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (!('code' in error)) return false;
  return error.code === 'CP_HOSTED_STORE_INCOMPATIBLE';
}

function validStoreState(input: unknown): HostedControlPlaneState {
  try {
    validateHostedControlPlaneState(input);
  } catch (error) {
    if (incompatibleStoreError(error)) throw error;
    hostedControlPlaneError(
      'HOSTED_STORE_CORRUPT',
      'hosted control-plane store state failed strict validation',
    );
  }
  return input as HostedControlPlaneState;
}

function assertStoreDocumentScope(
  document: RawStoreDocument,
  state: HostedControlPlaneState,
  expectedTenantId: string,
  expectedDeploymentId: string,
): void {
  if (
    document.tenantId !== expectedTenantId ||
    state.tenantId !== expectedTenantId
  ) {
    hostedControlPlaneError(
      'HOSTED_STORE_TENANT_MISMATCH',
      'hosted control-plane store tenant does not match the configured tenant',
    );
  }
  if (state.deploymentId !== expectedDeploymentId) {
    hostedControlPlaneError(
      'HOSTED_STORE_TENANT_MISMATCH',
      'hosted control-plane store deployment does not match the configured deployment',
    );
  }
}

function assertStoreDocumentExactKeys(document: RawStoreDocument): void {
  const keys = Object.keys(document);
  const expected = ['schemaVersion', 'tenantId', 'stateDigest', 'state'];
  if (
    keys.length !== expected.length ||
    !expected.every((key) => keys.includes(key))
  ) {
    hostedControlPlaneError(
      'HOSTED_STORE_CORRUPT',
      'hosted control-plane store document is malformed',
    );
  }
}

function validateStoreDocument(
  input: unknown,
  expectedTenantId: string,
  expectedDeploymentId: string,
): HostedControlPlaneStoreDocument {
  assertStoreDocumentRecord(input);
  const document = input;
  assertStoreDocumentExactKeys(document);
  if (document.schemaVersion !== HOSTED_CONTROL_PLANE_STORE_SCHEMA_VERSION) {
    hostedControlPlaneError(
      'HOSTED_STORE_INCOMPATIBLE',
      'hosted control-plane store schema version is incompatible',
    );
  }
  const state = validStoreState(document.state);
  assertStoreDocumentScope(
    document,
    state,
    expectedTenantId,
    expectedDeploymentId,
  );
  if (document.stateDigest !== digestControlPlaneJson(state)) {
    hostedControlPlaneError(
      'HOSTED_STORE_CORRUPT',
      'hosted control-plane store digest does not match state',
    );
  }
  return document as HostedControlPlaneStoreDocument;
}

/** Bounded atomic JSON-file store for one configured tenant in one process. */
export class JsonFileHostedControlPlaneStateStore implements HostedControlPlaneStateStore {
  private readonly filePath: string;
  private readonly tenantId: string;
  private readonly deploymentId: string;
  private readonly maxBytes: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    filePath: string,
    options: HostedControlPlaneJsonFileStoreOptions,
  ) {
    const normalizedPath = filePath.trim();
    if (!normalizedPath || !isAbsolute(normalizedPath)) {
      hostedControlPlaneError(
        'HOSTED_STORE_PATH_INVALID',
        'hosted control-plane store path must be a non-empty absolute file path',
      );
    }
    if (Buffer.byteLength(normalizedPath, 'utf8') > MAX_STORE_PATH_BYTES) {
      hostedControlPlaneError(
        'HOSTED_STORE_PATH_INVALID',
        'hosted control-plane store path exceeds the bounded byte length',
      );
    }
    validateHostedControlPlaneTenantMetadata({
      tenantId: options.tenantId,
      deploymentId: options.deploymentId,
    });
    this.filePath = normalizedPath;
    this.tenantId = options.tenantId;
    this.deploymentId = options.deploymentId;
    this.maxBytes = validMaxBytes(options.maxBytes);
  }

  private async serialized<T>(operation: () => T | Promise<T>): Promise<T> {
    const run = this.queue.then(() => operation());
    // Keep the chain available after a rejected operation: the public promise
    // still rejects for the caller, while this internal tail is intentionally
    // settled so later serialized operations are not permanently blocked.
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async read(): Promise<HostedControlPlaneState> {
    return this.serialized(() => this.readSynchronously());
  }

  async write(state: HostedControlPlaneState): Promise<void> {
    return this.serialized(() => {
      this.writeSynchronously(state);
    });
  }

  private readSynchronously(): HostedControlPlaneState {
    let fd: number | undefined;
    try {
      // Operator-configured absolute store paths are the explicit purpose of this primitive.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured store path is validated and intentionally dynamic.
      fd = openSync(this.filePath, constants.O_RDONLY | noFollowFlag());
    } catch (error) {
      if (missingFileError(error)) {
        return emptyHostedControlPlaneState(this.tenantId, this.deploymentId);
      }
      throw error;
    }
    try {
      assertRegularFile(fd);
      const size = fstatSync(fd).size;
      if (size > this.maxBytes) {
        hostedControlPlaneError(
          'HOSTED_STORE_TOO_LARGE',
          'hosted control-plane store exceeds the configured byte bound',
        );
      }
      const bytes = readAll(fd, size);
      const parsed = parseStoreDocument(decodeStoreBytes(bytes));
      return validateStoreDocument(parsed, this.tenantId, this.deploymentId)
        .state;
    } finally {
      closeBestEffort(fd);
    }
  }

  private writeSynchronously(state: HostedControlPlaneState): void {
    try {
      validateHostedControlPlaneState(state);
    } catch {
      hostedControlPlaneError(
        'HOSTED_CONTRACT_INPUT_INVALID',
        'hosted control-plane state failed strict validation',
      );
    }
    if (
      state.tenantId !== this.tenantId ||
      state.deploymentId !== this.deploymentId
    ) {
      hostedControlPlaneError(
        'HOSTED_STORE_TENANT_MISMATCH',
        'hosted control-plane state tenant or deployment does not match the configured scope',
      );
    }
    const serialized = canonicalizeControlPlaneJson(storeDocument(state));
    const byteLength = Buffer.byteLength(serialized, 'utf8');
    if (byteLength > this.maxBytes) {
      hostedControlPlaneError(
        'HOSTED_STORE_TOO_LARGE',
        'hosted control-plane store write exceeds the configured byte bound',
      );
    }
    // Concatenate rather than join(): preserving lexical `..` segments lets
    // the kernel resolve symlinked parent components the same way it will
    // resolve the final rename destination.
    const temporaryPath = `${dirname(
      this.filePath,
    )}${sep}.hosted-cp-${process.pid}-${randomUUID()}.tmp`;
    let fd: number | undefined;
    try {
      // Operator-configured absolute store paths are the explicit purpose of this primitive.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Random temporary store path is derived from the validated operator-configured path.
      fd = openSync(
        temporaryPath,
        constants.O_CREAT |
          constants.O_WRONLY |
          constants.O_EXCL |
          noFollowFlag(),
        0o600,
      );
      writeAll(fd, serialized);
      closeSync(fd);
      fd = undefined;
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Atomic rename intentionally uses the validated operator-configured store path and its random temporary sibling.
      renameSync(temporaryPath, this.filePath);
    } finally {
      if (fd !== undefined) closeBestEffort(fd);
      try {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- Cleanup intentionally uses the random temporary sibling of the validated operator-configured path.
        if (existsSync(temporaryPath)) unlinkSync(temporaryPath);
      } catch {
        // The original write/rename result remains authoritative.
      }
    }
  }
}
