import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { enhancementImplementationHandler } from '../../src/lib/handlers/objects/enho.ts';

describe('ENHO handler subtype-safe metadata serialization', () => {
  it('serializes proven XHH metadata without inventing implementation rows', async () => {
    const handler = enhancementImplementationHandler;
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
    const handler = enhancementImplementationHandler;

    await assert.rejects(
      () =>
        handler.serialize(
          { name: 'ZE_UNKNOWN', description: 'Ambiguous enhancement' },
          { sources: {} },
        ),
      /requires explicit subtype evidence/,
    );
  });

  it('omits SHORTTEXT when description evidence is missing or blank', async () => {
    const handler = enhancementImplementationHandler;

    const files = await handler.serialize(
      { name: 'ZE_UNKNOWN', type: 'ENHO/XHH' },
      { sources: {} },
    );

    assert.doesNotMatch(files[0]!.content, /<SHORTTEXT/);

    const blankFiles = await handler.serialize(
      { name: 'ZE_BLANK', type: 'ENHO/XHH', description: '   ' },
      { sources: {} },
    );

    assert.doesNotMatch(blankFiles[0]!.content, /<SHORTTEXT/);
  });

  it('omits SHORTTEXT when a loaded AdkBadi wrapper carries a blank dataSync description', async () => {
    const handler = enhancementImplementationHandler;

    // Mirror a real loaded AdkBadi: the wrapper-level `description` getter
    // falls back to the object name, while the loaded `dataSync.description`
    // is blank. unwrapData must read the dataSync payload, not the getter.
    const files = await handler.serialize({
      name: 'ZE_MY_BADI',
      description: 'ZE_MY_BADI',
      dataSync: {
        name: 'ZE_MY_BADI',
        type: 'ENHO/XHH',
        description: '',
      },
    });

    assert.match(files[0]!.content, /<TOOL>BADI_IMPL<\/TOOL>/);
    assert.doesNotMatch(files[0]!.content, /<SHORTTEXT/);
  });

  it('rejects conflicting tool evidence for proven XHH objects', async () => {
    const handler = enhancementImplementationHandler;

    await assert.rejects(
      () =>
        handler.serialize(
          {
            name: 'ZE_CONFLICT',
            type: 'ENHO/XHH',
            tool: 'HOOK_IMPL',
            description: 'Conflicting enhancement',
          },
          { sources: {} },
        ),
      /conflicting non-BADI_IMPL tool evidence/,
    );
  });

  it('preserves explicit flattened implementation evidence', async () => {
    const handler = enhancementImplementationHandler;

    const files = await handler.serialize(
      {
        name: 'ZE_IMPL',
        type: 'ENHO/XHH',
        description: 'Implementation evidence',
        badiName: 'ZBADI_TEST',
        implClass: 'ZCL_IMPL_TEST',
      },
      { sources: {} },
    );

    assert.match(files[0]!.content, /<BADI_NAME>ZBADI_TEST<\/BADI_NAME>/);
    assert.match(files[0]!.content, /<IMPL_CLASS>ZCL_IMPL_TEST<\/IMPL_CLASS>/);
  });
});
