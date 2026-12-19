import { describe, expect, it } from 'vitest';
import { isDmeeObjectType } from '../src/objects/repository/dmee';
import { isDmeeObjectType as isDmeeObjectTypeFromBarrel } from '../src/index';

describe('isDmeeObjectType', () => {
  it('matches the DMEE main type, tolerant of subtypes, case, and whitespace', () => {
    expect(isDmeeObjectType('DMEE')).toBe(true);
    expect(isDmeeObjectType('dmee')).toBe(true);
    expect(isDmeeObjectType('DMEE/K')).toBe(true);
    expect(isDmeeObjectType('  DMEE  ')).toBe(true);
  });

  it('rejects non-DMEE and lookalike types', () => {
    expect(isDmeeObjectType('PROG')).toBe(false);
    expect(isDmeeObjectType('DMEEX')).toBe(false);
    expect(isDmeeObjectType('XDMEE')).toBe(false);
    expect(isDmeeObjectType('')).toBe(false);
    expect(isDmeeObjectType('   ')).toBe(false);
  });

  it('is re-exported from the adk package barrel', () => {
    expect(isDmeeObjectTypeFromBarrel('DMEE')).toBe(true);
    expect(isDmeeObjectTypeFromBarrel('DMEEX')).toBe(false);
  });
});
