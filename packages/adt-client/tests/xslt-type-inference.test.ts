/**
 * Type inference for the read-only XSLT transformation metadata contract.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { TransformationResponse } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

describe('XSLT transformation type inference', () => {
  it('infers typed metadata without write lifecycle methods', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Metadata = Awaited<
      ReturnType<typeof client.adt.xslt.transformations.get>
    >;
    const responseCheck: Metadata extends TransformationResponse
      ? true
      : false = true;
    const responseNotNever: [Metadata] extends [never] ? false : true = true;
    const rootCheck: Metadata['transformation'] extends {
      name: string;
      type: string;
    }
      ? true
      : false = true;
    const booleanCheck: Metadata['transformation']['isGenerated'] extends
      boolean | undefined
      ? true
      : false = true;
    assert.ok(responseCheck);
    assert.ok(responseNotNever);
    assert.ok(rootCheck);
    assert.ok(booleanCheck);

    assert.equal(typeof client.adt.xslt.transformations.get, 'function');
    assert.equal(
      (client.adt.xslt.transformations as Record<string, unknown>)['post'],
      undefined,
    );
    assert.equal(
      (client.adt.xslt.transformations as Record<string, unknown>)['put'],
      undefined,
    );
    assert.equal(
      (client.adt.xslt.transformations as Record<string, unknown>)['delete'],
      undefined,
    );
    assert.equal(
      (client.adt.xslt.transformations as Record<string, unknown>)['lock'],
      undefined,
    );
  });
});
