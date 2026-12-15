/**
 * Bounded local JSONL audit-envelope spool.
 *
 * Exact durability contract: append ordering is guaranteed only for writes
 * performed synchronously through this object in one process. This primitive
 * does not claim fsync/power-loss durability, crash consistency, multi-process
 * append atomicity, immutability, WORM behavior, retention management, central
 * availability, or production collector evidence.
 */

import {
  constants,
  closeSync,
  fstatSync,
  ftruncateSync,
  openSync,
  readFileSync,
  statSync,
  writeSync,
} from 'node:fs';
import { isAbsolute } from 'node:path';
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

function openAppend(path: string): number {
  const fd = openSync(
    path,
    constants.O_CREAT |
      constants.O_WRONLY |
      constants.O_APPEND |
      noFollowFlag() |
      nonBlockingFlag(),
    0o600,
  );
  try {
    if (!fstatSync(fd).isFile()) {
      throw new ControlPlaneContractError(
        'CP_AUDIT_SPOOL_NOT_REGULAR_FILE',
        'control-plane audit spool path must be a regular file',
      );
    }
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

function appendLine(fd: number, line: string, maxBytes: number): void {
  const startedAt = fstatSync(fd).size;
  const lineBytes = Buffer.byteLength(line, 'utf8');
  if (startedAt + lineBytes > maxBytes) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_TOO_LARGE',
      'control-plane audit spool append exceeds the configured local byte bound',
    );
  }
  try {
    writeAll(fd, line);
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
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_BOUND_INVALID',
      'control-plane audit spool maxBytes must be a positive safe integer',
    );
  }
  return {
    append(envelope: CentralizedAuditEnvelope): void {
      const validated = validateCentralizedAuditEnvelope(envelope);
      const fd = openAppend(normalizedPath);
      try {
        appendLine(fd, `${JSON.stringify(validated)}\n`, maxBytes);
      } finally {
        closeSync(fd);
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

function readBoundedText(filePath: string, maxBytes: number): string {
  const size = statSync(filePath).size;
  if (size > maxBytes) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SPOOL_TOO_LARGE',
      'control-plane audit spool exceeds the configured local read bound',
    );
  }
  return readFileSync(filePath, 'utf8');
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
