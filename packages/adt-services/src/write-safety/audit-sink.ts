/** Synchronous local JSONL audit sink. */

import { constants, closeSync, openSync, writeSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { WriteSafetyAuditEvent, WriteSafetyAuditSink } from './audit';
import { WriteSafetyAuditConfigError } from './audit';

function noFollowFlag(): number {
  // O_NOFOLLOW is present on POSIX platforms. Where it is absent the sink
  // still uses normal append semantics and documents the platform boundary.
  return 'O_NOFOLLOW' in constants ? constants.O_NOFOLLOW : 0;
}

function openAppend(path: string): number {
  return openSync(
    path,
    constants.O_CREAT |
      constants.O_WRONLY |
      constants.O_APPEND |
      noFollowFlag(),
    0o600,
  );
}

function writeAll(fd: number, text: string): void {
  const buffer = Buffer.from(text, 'utf8');
  let offset = 0;
  while (offset < buffer.length) {
    offset += writeSync(fd, buffer, offset, buffer.length - offset);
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
        writeAll(fd, `${JSON.stringify(event)}\n`);
      } finally {
        closeSync(fd);
      }
    },
  };
}
