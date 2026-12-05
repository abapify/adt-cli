import { describe, expect, it } from 'vitest';
import { GctsAsxParseError, parseGctsAsxJson } from '../src/lib/asx-json';
import { ervigueDynpAsxJson } from './fixtures/ervigue-dynp';
import { ervigueProgAsxJson } from './fixtures/ervigue-prog';
import { rollingbastiProgAsxJson } from './fixtures/rollingbasti-prog';
import { sapSeoclassNametabAsxJson } from './fixtures/sap-seoclass-nametab';

describe('parseGctsAsxJson', () => {
  it('parses the evidenced ErVigue PROG object blob envelope', () => {
    const parsed = parseGctsAsxJson(ervigueProgAsxJson);

    expect(parsed.map((entry) => entry.table)).toEqual([
      'TADIR',
      'TRDIR',
      'TRDIRT',
    ]);
    expect(parsed[0].data).toHaveLength(1);
    expect(parsed[0].data?.[0]).toMatchObject({
      PGMID: 'R3TR',
      OBJECT: 'PROG',
      OBJ_NAME: 'ZPROGRAM',
      DEVCLASS: 'ZGCTS_PCKGE',
    });
  });

  it('parses the evidenced Rollingbasti PROG object blob envelope', () => {
    const parsed = parseGctsAsxJson(rollingbastiProgAsxJson);

    expect(parsed.map((entry) => entry.table)).toEqual([
      'TADIR',
      'TRDIR',
      'TRDIRT',
    ]);
    expect(parsed[1].data?.[0]).toMatchObject({
      NAME: 'ZPRG_A4G',
      DBAPL: 'S',
      LDBNAME: 'D$S',
    });
  });

  it('preserves representative DYNP rows, numeric values, and empty data arrays', () => {
    const parsed = parseGctsAsxJson(ervigueDynpAsxJson);

    expect(parsed.map((entry) => entry.table)).toEqual([
      'D020S',
      'D020T',
      'D021S',
      'D021T',
      'D022S',
      'D023S',
    ]);
    expect(parsed[1].data?.[0]?.DYNR).toBe(1000);
    expect(parsed[2].data?.[0]?.COUNTER).toBe(1);
    expect(parsed[2].data?.[0]?.RES1).toContain('X');
    expect(parsed[4].data).toEqual([]);
  });

  it('parses nametab rows and optional properties rows', () => {
    const parsed = parseGctsAsxJson(sapSeoclassNametabAsxJson);

    expect(parsed).toHaveLength(1);
    expect(parsed[0].table).toBe('SEOCLASS');
    expect(parsed[0].nametab?.map((row) => row.NAME)).toEqual([
      'CLSNAME',
      'CLSTYPE',
      'UUID',
      'REMOTE',
    ]);
    expect(parsed[0].properties?.[0]).toMatchObject({
      CLIENTDEPENDENCY: 'NO',
      DELIVERYCLASS: 'W',
    });
  });

  it('preserves unknown table names, envelope fields, and row fields exactly', () => {
    const input = JSON.stringify([
      {
        table: 'ZUNKNOWN_TABLE',
        futureEnvelopeField: { nested: [true, 7, 'x'] },
        data: [
          {
            KNOWN_TO_NOBODY: 'preserved',
            NESTED: { value: 42 },
            LIST: [1, null, 'three'],
          },
        ],
      },
    ]);

    const parsed = parseGctsAsxJson(input);

    expect(parsed[0].table).toBe('ZUNKNOWN_TABLE');
    expect(parsed[0].futureEnvelopeField).toEqual({
      nested: [true, 7, 'x'],
    });
    expect(parsed[0].data?.[0]).toEqual({
      KNOWN_TO_NOBODY: 'preserved',
      NESTED: { value: 42 },
      LIST: [1, null, 'three'],
    });
  });

  it.each([
    ['malformed JSON', '{'],
    ['non-array top-level JSON', '{"table":"TADIR","data":[]}'],
  ])('fails closed for %s', (_label, input) => {
    expect(() => parseGctsAsxJson(input)).toThrow(GctsAsxParseError);
  });

  it.each([
    ['non-object entry', '[42]'],
    ['missing table', '[{"data":[]}]'],
    ['empty table', '[{"table":" ","data":[]}]'],
    ['missing data and nametab payload', '[{"table":"TADIR"}]'],
    ['non-array data', '[{"table":"TADIR","data":{}}]'],
    ['scalar data row', '[{"table":"TADIR","data":["x"]}]'],
    ['array data row', '[{"table":"TADIR","data":[[]]}]'],
    ['null data row', '[{"table":"TADIR","data":[null]}]'],
    ['non-array nametab', '[{"table":"TADIR","nametab":{}}]'],
    [
      'non-object properties row',
      '[{"table":"TADIR","nametab":[],"properties":[1]}]',
    ],
  ])('fails closed for %s', (_label, input) => {
    expect(() => parseGctsAsxJson(input)).toThrowError(GctsAsxParseError);
  });

  it('reports INVALID_JSON and INVALID_ENVELOPE error codes distinctly', () => {
    try {
      parseGctsAsxJson('{');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(GctsAsxParseError);
      expect((error as GctsAsxParseError).code).toBe('GCTS_ASX_INVALID_JSON');
      expect((error as GctsAsxParseError).cause).toBeInstanceOf(SyntaxError);
    }

    try {
      parseGctsAsxJson('{"table":"TADIR"}');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(GctsAsxParseError);
      expect((error as GctsAsxParseError).code).toBe(
        'GCTS_ASX_INVALID_ENVELOPE',
      );
    }
  });
});
