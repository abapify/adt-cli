/**
 * Bounded local JSONL audit-envelope spool.
 *
 * Exact durability contract: append ordering is guaranteed only for writes
 * performed synchronously through this object in one process. This primitive
 * does not claim fsync/power-loss durability, crash consistency, multi-process
 * append atomicity, immutability, WORM behavior, retention management, central
 * availability, or production collector evidence. Acceptance means the
 * synchronous write calls accepted the bytes; close is resource cleanup and
 * never rewrites that acceptance because deferred-write durability is not claimed.
 */

import {
  constants,
  closeSync,
  fstatSync,
  ftruncateSync,
  openSync,
  readSync,
  writeSync,
} from 'node:fs';
import { isAbsolute } from 'node:path';
import { TextDecoder } from 'node:util';
import type { CentralizedAuditEnvelope } from './audit-contracts';
import type { ControlPlaneAuditEnvelopeSink } from './audit-producer';
import { validateCentralizedAuditEnvelope } from './audit-envelope';
import { ControlPlaneContractError } from './types';

const DEFAULT_MAX_BYTES = 1024 * 1024;
const DEFAULT_MAX_EVENTS = 1024;

function noFollowFlag(): number {
  return 'O_NOFOLLOW' in constants ? constants.O_NOFOLLOW : 0;
}

function nonBlockingFlag(): number {
  return 'O_NONBLOCK' in constants ? constants.O_NONBLOCK : 0;
}

function assertRegularFileDescriptor(fd: number): void {
  if (fstatSync(fd).isFile()) return;
  throw new ControlPlaneContractError(
    'CP_AUDIT_SPOOL_NOT_REGULAR_FILE',
    'control-plane audit spool path must be a regular file',
  );
}

function openAppend(path: string): number {
  // Operator-configured absolute spool paths are the explicit purpose of this primitive; validation bounds them to regular files.
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured spool path is validated and intentionally dynamic.
  const fd = openSync(
    path,
    constants.O_CREAT |
      constants.O_RDWR |
      constants.O_APPEND |
      noFollowFlag() |
      nonBlockingFlag(),
    0o600,
  );
  try {
    assertRegularFileDescriptor(fd);
    return fd;
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // Open/type failure remains authoritative.
    }
    throw error;
  }
}

function closeBestEffort(fd: number): void {
  try {
    closeSync(fd);
  } catch {
    // Close is resource cleanup for this primitive. Capture acceptance is the
    // synchronous write returning byte counts; no deferred-write durability is
    // claimed, so cleanup failure must not retroactively rewrite acceptance.
  }
}

function writeAll(fd: number, text: string): void {
  const buffer = Buffer.from(text, 'utf8');
  let offset = 0;
  while (offset < buffer.length) {
    const written = writeSync(fd, buffer, offset, buffer.length - offset);
    if (written === 0) {
      throw new Error('control-plane audit spool write made no progress');
    }
    offset += written;
  }
}

function appendState(
  fd: number,
  size: number,
  maxBytes: number,
): { readonly recordCount: number; readonly needsSeparator: boolean } {
  if (size === 0) return { recordCount: 0, needsSeparator: false };
  if (size > maxBytes) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_TOO_LARGE',
      'control-plane audit spool append exceeds the configured local byte bound',
    );
  }
  const content = readDescriptorBounded(fd, size);
  let newlineCount = 0;
  for (const byte of content) {
    if (byte === 10) newlineCount += 1;
  }
  const needsSeparator = content[content.length - 1] !== 10;
  return {
    recordCount: newlineCount + (needsSeparator ? 1 : 0),
    needsSeparator,
  };
}

function appendLine(
  fd: number,
  line: string,
  maxBytes: number,
  maxEvents: number,
): void {
  const startedAt = fstatSync(fd).size;
  const state = appendState(fd, startedAt, maxBytes);
  if (state.recordCount >= maxEvents) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_TOO_MANY_EVENTS',
      'control-plane audit spool append exceeds the configured event-count bound',
    );
  }
  const text = `${state.needsSeparator ? '\n' : ''}${line}`;
  const lineBytes = Buffer.byteLength(text, 'utf8');
  if (startedAt + lineBytes > maxBytes) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_TOO_LARGE',
      'control-plane audit spool append exceeds the configured local byte bound',
    );
  }
  try {
    writeAll(fd, text);
  } catch (error) {
    try {
      ftruncateSync(fd, startedAt);
    } catch {
      // Original append failure remains authoritative.
    }
    throw error;
  }
}

export interface CreateControlPlaneAuditSpoolOptions {
  /** Inclusive local byte ceiling enforced before each synchronous append. Cross-process size atomicity is not claimed. */
  readonly maxBytes?: number;
  /** Inclusive local event-count ceiling enforced before each synchronous append. */
  readonly maxEvents?: number;
}

function spoolWriteBounds(options: CreateControlPlaneAuditSpoolOptions): {
  readonly maxBytes: number;
  readonly maxEvents: number;
} {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_BOUND_INVALID',
      'control-plane audit spool maxBytes must be a positive safe integer',
    );
  }
  if (!Number.isSafeInteger(maxEvents) || maxEvents < 1) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_BOUND_INVALID',
      'control-plane audit spool maxEvents must be a positive safe integer',
    );
  }
  return { maxBytes, maxEvents };
}

/** Create the bounded local JSONL envelope sink documented above. */
export function createJsonlControlPlaneAuditEnvelopeSink(
  filePath: string,
  options: CreateControlPlaneAuditSpoolOptions = {},
): ControlPlaneAuditEnvelopeSink {
  const normalizedPath = filePath.trim();
  if (!normalizedPath || !isAbsolute(normalizedPath)) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_PATH_INVALID',
      'control-plane audit spool path must be a non-empty absolute file path',
    );
  }
  const { maxBytes, maxEvents } = spoolWriteBounds(options);
  return {
    append(envelope: CentralizedAuditEnvelope): void {
      const validated = validateCentralizedAuditEnvelope(envelope);
      const fd = openAppend(normalizedPath);
      try {
        appendLine(fd, `${JSON.stringify(validated)}\n`, maxBytes, maxEvents);
      } finally {
        closeBestEffort(fd);
      }
    },
  };
}

export interface ReadControlPlaneAuditSpoolOptions {
  readonly maxBytes?: number;
  readonly maxEvents?: number;
}

function positiveBound(value: number | undefined, fallback: number): number {
  const bound = value ?? fallback;
  if (!Number.isSafeInteger(bound) || bound < 1) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_BOUND_INVALID',
      'control-plane audit spool read bounds must be positive safe integers',
    );
  }
  return bound;
}

function openRead(path: string): number {
  // Operator-configured absolute spool paths are the explicit purpose of this primitive; validation bounds reads to a bounded regular file.
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Operator-configured spool path is validated and intentionally dynamic.
  const fd = openSync(
    path,
    constants.O_RDONLY | noFollowFlag() | nonBlockingFlag(),
  );
  try {
    assertRegularFileDescriptor(fd);
    return fd;
  } catch (error) {
    closeBestEffort(fd);
    throw error;
  }
}

function throwSpoolTooLarge(): never {
  throw new ControlPlaneContractError(
    'CP_AUDIT_SPOOL_TOO_LARGE',
    'control-plane audit spool exceeds the configured local read bound',
  );
}

function readDescriptorBounded(fd: number, capacity: number): Buffer {
  const buffer = Buffer.alloc(capacity);
  let offset = 0;
  while (offset < capacity) {
    const read = readSync(fd, buffer, offset, capacity - offset, null);
    if (read === 0) break;
    offset += read;
  }
  return buffer.subarray(0, offset);
}

const fatalUtf8Decoder = new TextDecoder('utf-8', { fatal: true });

function readBoundedText(filePath: string, maxBytes: number): string {
  const fd = openRead(filePath);
  try {
    if (fstatSync(fd).size > maxBytes) throwSpoolTooLarge();
    const capacity = Math.min(fstatSync(fd).size + 1, maxBytes + 1);
    const content = readDescriptorBounded(fd, capacity);
    if (content.length > maxBytes) throwSpoolTooLarge();
    try {
      return fatalUtf8Decoder.decode(content);
    } catch {
      throw new ControlPlaneContractError(
        'CP_AUDIT_SPOOL_MALFORMED_LINE',
        'control-plane audit spool is not valid UTF-8',
      );
    }
  } finally {
    closeBestEffort(fd);
  }
}

function parseSpoolLine(line: string, index: number): CentralizedAuditEnvelope {
  try {
    return validateCentralizedAuditEnvelope(JSON.parse(line));
  } catch (error) {
    if (error instanceof ControlPlaneContractError) throw error;
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_MALFORMED_LINE',
      `control-plane audit spool line ${index + 1} is malformed`,
    );
  }
}

/** Read and strictly validate a bounded local spool. Malformed lines fail loudly. */
export function readJsonlControlPlaneAuditSpool(
  filePath: string,
  options: ReadControlPlaneAuditSpoolOptions = {},
): readonly CentralizedAuditEnvelope[] {
  const maxBytes = positiveBound(options.maxBytes, DEFAULT_MAX_BYTES);
  const maxEvents = positiveBound(options.maxEvents, DEFAULT_MAX_EVENTS);
  const lines = readBoundedText(filePath, maxBytes)
    .split('\n')
    .filter((line) => line.trim() !== '');
  if (lines.length > maxEvents) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_TOO_MANY_EVENTS',
      'control-plane audit spool exceeds the configured event-count bound',
    );
  }
  return Object.freeze(lines.map((line, index) => parseSpoolLine(line, index)));
}
