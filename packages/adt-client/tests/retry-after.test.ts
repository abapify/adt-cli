import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
  parseRetryAfter,
} from '../src/retry-after';

const NOW = Date.UTC(2026, 4, 12, 12, 0, 0);
const now = () => NOW;

describe('parseRetryAfter', () => {
  it('parses RFC 7231 delta-seconds with header provenance', () => {
    expect(parseRetryAfter('2', { fallbackMs: 250, now })).toEqual({
      delayMs: 2000,
      source: 'header',
    });
  });

  it('accepts surrounding whitespace and zero delta-seconds', () => {
    expect(parseRetryAfter(' 0 ', { fallbackMs: 250, now })).toEqual({
      delayMs: 0,
      source: 'header',
    });
  });

  it('clamps large delta-seconds to the bounded maximum', () => {
    expect(parseRetryAfter('30', { fallbackMs: 250, now })).toEqual({
      delayMs: DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
      source: 'header',
    });
  });

  it('parses a future HTTP-date against the injected clock', () => {
    const header = new Date(NOW + 2000).toUTCString();

    expect(parseRetryAfter(header, { fallbackMs: 250, now })).toEqual({
      delayMs: 2000,
      source: 'header',
    });
  });

  it('clamps a future HTTP-date to the bounded maximum', () => {
    const header = new Date(NOW + 60_000).toUTCString();

    expect(parseRetryAfter(header, { fallbackMs: 250, now })).toEqual({
      delayMs: DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
      source: 'header',
    });
  });

  it.each(['Tuesday, 12-May-26 12:00:02 GMT', 'Tue May 12 12:00:02 2026'])(
    'parses the RFC 7231 HTTP-date form %j',
    (header) => {
      expect(parseRetryAfter(header, { fallbackMs: 250, now })).toEqual({
        delayMs: 2000,
        source: 'header',
      });
    },
  );

  it('resolves RFC 850 two-digit years with the 50-year future window', () => {
    expect(
      parseRetryAfter('Saturday, 01-Jan-50 00:00:00 GMT', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({
      delayMs: DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
      source: 'header',
    });
    expect(
      parseRetryAfter('Tuesday, 01-Jan-80 00:00:00 GMT', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({ delayMs: 250, source: 'fallback' });
  });

  it('applies the RFC 850 fifty-year window to the exact timestamp', () => {
    expect(
      parseRetryAfter('Tuesday, 12-May-76 12:00:01 GMT', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({ delayMs: 250, source: 'fallback' });
    expect(
      parseRetryAfter('Tuesday, 12-May-76 11:59:59 GMT', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({
      delayMs: DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
      source: 'header',
    });
  });

  it('uses fallback provenance for a calendar-invalid HTTP-date', () => {
    expect(
      parseRetryAfter('Sat, 30 Feb 2027 00:00:02 GMT', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({ delayMs: 250, source: 'fallback' });
  });

  it('preserves valid leap-day HTTP-dates', () => {
    expect(
      parseRetryAfter('Tue, 29 Feb 2028 12:00:02 GMT', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({
      delayMs: DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
      source: 'header',
    });
  });

  it('requires the RFC 7231 padding for single-digit asctime days', () => {
    expect(
      parseRetryAfter('Tue Jun  2 12:00:02 2026', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({
      delayMs: DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
      source: 'header',
    });
    expect(
      parseRetryAfter('Tue May 2 12:00:02 2026', {
        fallbackMs: 250,
        now,
      }),
    ).toEqual({ delayMs: 250, source: 'fallback' });
  });

  it('parses asctime dates as UTC independent of the process timezone', () => {
    const originalTz = process.env.TZ;
    process.env.TZ = 'Asia/Tokyo';
    try {
      expect(
        parseRetryAfter('Tue May 12 12:00:02 2026', {
          fallbackMs: 250,
          now,
        }),
      ).toEqual({ delayMs: 2000, source: 'header' });
    } finally {
      if (originalTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalTz;
      }
    }
  });

  it.each([undefined, null, '', '   ', 'tomorrow', '1.5', 'NaN'])(
    'uses fallback provenance for missing or malformed input %j',
    (header) => {
      expect(parseRetryAfter(header, { fallbackMs: 250, now })).toEqual({
        delayMs: 250,
        source: 'fallback',
      });
    },
  );

  it('uses fallback provenance for a future non-RFC date format', () => {
    expect(
      parseRetryAfter('2026-05-12T12:00:02Z', { fallbackMs: 250, now }),
    ).toEqual({
      delayMs: 250,
      source: 'fallback',
    });
  });

  it.each(['-1', '+1'])(
    'uses fallback provenance for signed numeric input %s',
    (header) => {
      expect(parseRetryAfter(header, { fallbackMs: 250, now })).toEqual({
        delayMs: 250,
        source: 'fallback',
      });
    },
  );

  it('uses fallback provenance when decimal digits become non-finite', () => {
    expect(parseRetryAfter('9'.repeat(400), { fallbackMs: 250, now })).toEqual({
      delayMs: 250,
      source: 'fallback',
    });
    expect(parseRetryAfter('9'.repeat(308), { fallbackMs: 250, now })).toEqual({
      delayMs: 250,
      source: 'fallback',
    });
  });

  it('uses fallback provenance for a past HTTP-date', () => {
    const header = new Date(NOW - 1).toUTCString();

    expect(parseRetryAfter(header, { fallbackMs: 250, now })).toEqual({
      delayMs: 250,
      source: 'fallback',
    });
  });

  it('uses fallback provenance for an HTTP-date equal to now', () => {
    const header = new Date(NOW).toUTCString();

    expect(parseRetryAfter(header, { fallbackMs: 250, now })).toEqual({
      delayMs: 250,
      source: 'fallback',
    });
  });

  it('clamps fallback into the documented lower and upper bounds', () => {
    expect(parseRetryAfter(undefined, { fallbackMs: 99_000, now })).toEqual({
      delayMs: DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
      source: 'fallback',
    });
    expect(parseRetryAfter(undefined, { fallbackMs: -10, now })).toEqual({
      delayMs: 0,
      source: 'fallback',
    });
  });

  it('supports a custom maximum for focused embedding tests', () => {
    expect(
      parseRetryAfter('3', {
        fallbackMs: 250,
        now,
        maxDelayMs: 1000,
      }),
    ).toEqual({ delayMs: 1000, source: 'header' });
  });

  it('rejects an invalid maximum instead of retrying unboundedly', () => {
    expect(() =>
      parseRetryAfter('1', { fallbackMs: 250, now, maxDelayMs: -1 }),
    ).toThrow(RangeError);
  });
});
