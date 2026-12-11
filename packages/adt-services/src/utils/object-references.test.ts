import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { extractAdtObjectReferences } from './object-references';

describe('extractAdtObjectReferences', () => {
  it('extracts direct objectReference arrays', () => {
    const objectReference = [{ name: 'ZCL_ONE' }, { name: 'ZCL_TWO' }];

    assert.deepEqual(extractAdtObjectReferences({ objectReference }), [
      { name: 'ZCL_ONE' },
      { name: 'ZCL_TWO' },
    ]);
  });

  it('normalizes a direct single objectReference', () => {
    assert.deepEqual(
      extractAdtObjectReferences({ objectReference: { name: 'ZCL_ONE' } }),
      [{ name: 'ZCL_ONE' }],
    );
  });

  it('extracts objectReferences.objectReference envelopes', () => {
    assert.deepEqual(
      extractAdtObjectReferences({
        objectReferences: { objectReference: { name: 'ZCL_ONE' } },
      }),
      [{ name: 'ZCL_ONE' }],
    );
  });

  it('extracts mainObject.objectReference envelopes', () => {
    assert.deepEqual(
      extractAdtObjectReferences({
        mainObject: { objectReference: [{ name: 'ZCL_ONE' }] },
      }),
      [{ name: 'ZCL_ONE' }],
    );
  });

  it('returns an empty list for absent or non-object envelopes', () => {
    assert.deepEqual(extractAdtObjectReferences(undefined), []);
    assert.deepEqual(extractAdtObjectReferences(null), []);
    assert.deepEqual(extractAdtObjectReferences('not-an-envelope'), []);
    assert.deepEqual(extractAdtObjectReferences({}), []);
  });
});
