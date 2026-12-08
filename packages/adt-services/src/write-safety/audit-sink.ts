/** Synchronous local JSONL audit sink. */

import {
  constants,
  closeSync,
  fstatSync,
  ftruncateSync,
  openSync,
  writeSync,
} from 'node:fs';
import { isAbsolute } from 'node:path';
import type { WriteSafetyAuditEvent, WriteSafetyAuditSink } from './audit';
import { WriteSafetyAuditConfigError } from './audit';

function noFollowFlag(): number {
  // O_NOFOLLOW is present on POSIX platforms. Where it is absent the sink
  // still uses normal append semantics and documents the platform boundary.
  return 'O_NOFOLLOW' in constants ? constants.O_NOFOLLOW : 0;
}

function nonBlockingFlag(): number {
  // Used only long enough to reject FIFOs/devices without blocking open; the
  // subsequent fstat admits regular files only.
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
      throw new WriteSafetyAuditConfigError(
        'write-safety audit file path must be a regular file',
      );
    }
    return fd;
  } catch (error) {
    try {
      closeSync(fd);
    } catch {
      // The open/admission failure remains authoritative.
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
      throw new Error('write-safety audit write made no progress');
    }
    offset += written;
  }
}

function appendLine(fd: number, line: string): void {
  const startedAt = fstatSync(fd).size;
  try {
    writeAll(fd, line);
  } catch (error) {
    // Best-effort rollback for the single-process local sink. Concurrent
    // writers remain outside the contract and are documented as operator
    // coordination, so this does not claim cross-process atomicity.
    try {
      ftruncateSync(fd, startedAt);
    } catch {
      // The original write failure remains authoritative.
    }
    throw error;
  }
}

/**
 * Create a validating synchronous JSONL sink. The file is opened per append so
 * external rotation tools can replace it; no rotation, cross-process atomicity,
 * durability-after-crash, or tamper-evidence guarantee is implied.
 */
export function createJsonlWriteSafetyAuditSink(
  filePath: string,
): WriteSafetyAuditSink {
  const normalizedPath = filePath.trim();
  if (!normalizedPath) {
    throw new WriteSafetyAuditConfigError(
      'write-safety audit file path must not be empty',
    );
  }
  if (!isAbsolute(normalizedPath)) {
    throw new WriteSafetyAuditConfigError(
      'write-safety audit file path must be absolute',
    );
  }
  return {
    append(event: WriteSafetyAuditEvent): void {
      const fd = openAppend(normalizedPath);
      try {
        appendLine(fd, `${JSON.stringify(event)}\n`);
      } finally {
        closeSync(fd);
      }
    },
  };
}
