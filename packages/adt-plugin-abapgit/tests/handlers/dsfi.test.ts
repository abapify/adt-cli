import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getHandler } from '../../src/lib/handlers/base.ts';
import '../../src/lib/handlers/objects/index.ts';

describe('DSFI AFF handler', () => {
  it('preserves the JSON document returned by source/main', async () => {
    const handler = getHandler('DSFI');
    assert.ok(handler);
    const definition = {
      formatVersion: '1' as const,
      header: {
        description: 'Scalar function implementation',
        originalLanguage: 'en',
      },
      scalarFunctionName: 'Z_AFF_DSFD',
      engine: 'analyticalEngine' as const,
    };
    const object = {
      name: 'Z_AFF_DSFI',
      getSource: async () => definition,
    };
    const files = await handler.serialize(object);
    assert.deepEqual(
      files.map((file) => file.path),
      ['z_aff_dsfi.dsfi.json'],
    );
    assert.deepEqual(JSON.parse(files[0]!.content), definition);
  });

  it('uses the explicit main source instead of the object getter when supplied', async () => {
    const handler = getHandler('DSFI');
    assert.ok(handler);
    const explicitDefinition = {
      formatVersion: '1' as const,
      header: {
        description: 'Explicit source snapshot',
        originalLanguage: 'en',
      },
      scalarFunctionName: 'Z_AFF_DSFD',
      engine: 'sqlEngine' as const,
    };
    const object = {
      name: 'Z_AFF_DSFI',
      getSource: async () => {
        throw new Error(
          'must not read mutable source when sources are supplied',
        );
      },
    };

    const files = await handler.serialize(object, {
      sources: { main: JSON.stringify(explicitDefinition) },
    });

    assert.deepEqual(JSON.parse(files[0]!.content), explicitDefinition);
  });

  it('rejects explicit source components other than main', async () => {
    const handler = getHandler('DSFI');
    assert.ok(handler);
    const object = {
      name: 'Z_AFF_DSFI',
      getSource: async () => ({ formatVersion: '1' }),
    };

    await assert.rejects(
      handler.serialize(object, {
        sources: { main: '{}', extra: 'ignored' },
      }),
      (error: unknown) => {
        assert.equal(
          (error as { code?: string }).code,
          'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        );
        assert.match((error as Error).message, /'main'/);
        return true;
      },
    );
  });
});
