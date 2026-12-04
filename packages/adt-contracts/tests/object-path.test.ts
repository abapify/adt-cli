import { describe, expect, it } from 'vitest';
import {
  appendObjectNamePathSegment,
  ObjectPathEncodingError,
} from '../src/adt/object-path';

const collection = '/sap/bc/adt/discovered/objects/';

describe('appendObjectNamePathSegment Unicode validation', () => {
  it('accepts a high surrogate immediately followed by its low surrogate', () => {
    expect(appendObjectNamePathSegment(collection, 'Z😀OBJECT')).toBe(
      '/sap/bc/adt/discovered/objects/z%F0%9F%98%80object',
    );
  });

  it('accepts adjacent valid astral characters as complete surrogate pairs', () => {
    expect(appendObjectNamePathSegment(collection, 'Z😀😀')).toBe(
      '/sap/bc/adt/discovered/objects/z%F0%9F%98%80%F0%9F%98%80',
    );
  });

  it.each([
    ['unpaired high surrogate', 'Z\uD83D', 1, 'high'],
    ['unpaired low surrogate', 'Z\uDE00', 1, 'low'],
    ['high surrogate followed by a BMP character', 'Z\uD83DA', 1, 'high'],
    ['low surrogate after a valid pair', 'Z😀\uDE00', 3, 'low'],
  ])(
    'rejects %s with a deterministic object-path error',
    (_label, name, codeUnitIndex, surrogateKind) => {
      const failure = ObjectPathEncodingError;
      expect(() => appendObjectNamePathSegment(collection, name)).toThrowError(
        failure,
      );
      try {
        appendObjectNamePathSegment(collection, name);
        expect.unreachable('unpaired surrogate must be rejected');
      } catch (error) {
        expect(error).toBeInstanceOf(ObjectPathEncodingError);
        expect(error).not.toBeInstanceOf(URIError);
        expect((error as ObjectPathEncodingError).codeUnitIndex).toBe(
          codeUnitIndex,
        );
        expect((error as Error).message).toContain(
          `unpaired ${surrogateKind} surrogate at code unit index ${codeUnitIndex}`,
        );
      }
    },
  );
});
