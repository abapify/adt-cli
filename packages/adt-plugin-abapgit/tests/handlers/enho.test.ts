import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getHandler } from '../../src/lib/handlers/base.ts';
import '../../src/lib/handlers/objects/index.ts';

describe('ENHO handler subtype-safe metadata serialization', () => {
  it('serializes proven XHH metadata without inventing implementation rows', async () => {
    const handler = getHandler('ENHO');
    assert.ok(handler);
    const object = {
      name: 'ZE_ENHO_TEST',
      type: 'ENHO/XHH',
      description: 'BAdI implementation metadata',
    };

    const files = await handler.serialize(object, { sources: {} });

    assert.deepEqual(
      files.map((file) => file.path),
      ['ze_enho_test.enho.xml'],
    );
    const content = files[0]!.content;
    assert.match(content, /<TOOL>BADI_IMPL<\/TOOL>/);
    assert.match(
      content,
      /<SHORTTEXT>BAdI implementation metadata<\/SHORTTEXT>/,
    );
    assert.doesNotMatch(content, /<IMPL(?:\s|\/|>)/);
    assert.doesNotMatch(content, /ENH_BADI_IMPL_DATA/);
  });

  it('fails closed instead of guessing BADI_IMPL for missing subtype evidence', async () => {
    const handler = getHandler('ENHO');
    assert.ok(handler);

    await assert.rejects(
      () =>
        handler.serialize(
          { name: 'ZE_UNKNOWN', description: 'Ambiguous enhancement' },
          { sources: {} },
        ),
      /requires explicit subtype evidence/,
    );
  });

  it('fails closed when required metadata description evidence is absent', async () => {
    const handler = getHandler('ENHO');
    assert.ok(handler);

    await assert.rejects(
      () =>
        handler.serialize(
          { name: 'ZE_UNKNOWN', type: 'ENHO/XHH' },
          { sources: {} },
        ),
      /requires typed metadata description/,
    );
  });
});
