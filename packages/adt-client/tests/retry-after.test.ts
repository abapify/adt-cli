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
