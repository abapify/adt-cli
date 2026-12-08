import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WriteSafetyAuditEvent } from './audit';
import { createJsonlWriteSafetyAuditSink } from './audit-sink';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return {
    ...actual,
    writeSync: vi.fn(actual.writeSync),
  };
});

const EVENT: WriteSafetyAuditEvent = {
  schemaVersion: 'write-safety-audit/v1',
  timestamp: '2026-01-01T00:00:00.000Z',
  correlationId: '00000000-0000-4000-8000-000000000000',
  surface: 'cli',
  operation: 'source put',
  decision: 'allow',
  reasonCode: 'WRITE_SAFETY_ALLOWED',
  reason: 'allowed',
  policyVersion: 'write-safety-policy/v1',
  evaluationPoint: 'surface',
  effectiveRiskClasses: ['write'],
  unknownOperation: false,
  inputDependent: false,
  mutationSuppressed: false,
};

describe('jsonl write-safety audit sink failure recovery', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'write-safety-audit-sink-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('restores the pre-append length after a partial failed append', (context) => {
    if (process.platform === 'win32') context.skip();
    const file = join(dir, 'audit.jsonl');
    writeFileSync(file, 'existing\n', { mode: 0o600 });
    const writeMock = writeSync as unknown as {
      getMockImplementation():
        | ((
            fd: number,
            buffer: Buffer,
            offset?: number,
            length?: number,
          ) => number)
        | undefined;
      mockImplementationOnce(
        implementation: (
          fd: number,
          buffer: Buffer,
          offset?: number,
          length?: number,
        ) => number,
      ): typeof writeMock;
    };
    const realWrite = writeMock.getMockImplementation();
    if (!realWrite)
      throw new Error('writeSync mock is missing its implementation');

    writeMock
      .mockImplementationOnce(
        (fd, buffer, offset = 0, length = buffer.length) =>
          realWrite(fd, buffer, offset, Math.min(10, length)),
      )
      .mockImplementationOnce(() => {
        throw new Error('ENOSPC');
      });

    expect(() => createJsonlWriteSafetyAuditSink(file).append(EVENT)).toThrow(
      'ENOSPC',
    );
    expect(readFileSync(file, 'utf8')).toBe('existing\n');
  });
});
