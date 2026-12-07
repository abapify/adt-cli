import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckinResult } from '../services/checkin';
import { printCheckinResult } from './checkin';

function checkinResult(overrides: {
  failed: number;
  aborted?: boolean;
}): CheckinResult {
  return {
    sourceDir: '/tmp/checkin',
    format: 'abapgit',
    discovered: 1,
    actions: {},
    apply: {
      tiers: [],
      totals: {
        saved: 0,
        failed: overrides.failed,
        unchanged: 0,
        activated: 0,
      },
      aborted: overrides.aborted ?? false,
    },
    groups: [],
    aborted: overrides.aborted ?? false,
    summary: '',
  };
}

describe('printCheckinResult', () => {
  const originalExitCode = process.exitCode;

  afterEach(() => {
    process.exitCode = originalExitCode;
    vi.restoreAllMocks();
  });

  it('keeps JSON output successful when no object failed', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    process.exitCode = undefined;

    printCheckinResult(checkinResult({ failed: 0 }), true);

    expect(process.exitCode).toBeUndefined();
  });

  it('exits nonzero for failed JSON checkins without changing the payload', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    process.exitCode = undefined;

    printCheckinResult(checkinResult({ failed: 1 }), true);

    expect(process.exitCode).toBe(1);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.parse(log.mock.calls[0]?.[0] as string)).toMatchObject({
      apply: { totals: { failed: 1 } },
    });
  });

  it('exits nonzero for aborted JSON checkins', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    process.exitCode = undefined;

    printCheckinResult(checkinResult({ failed: 0, aborted: true }), true);

    expect(process.exitCode).toBe(1);
  });
});
