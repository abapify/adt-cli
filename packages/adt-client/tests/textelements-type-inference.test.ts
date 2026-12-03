/**
 * Type inference for read-only program textelements contracts.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { ProgramTextElementsResponse } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

describe('Program textelements type inference', () => {
  it('infers typed metadata and plain payload responses without write methods', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Metadata = Awaited<
      ReturnType<typeof client.adt.textelements.programs.get>
    >;
    const metadataCheck: Metadata extends ProgramTextElementsResponse
      ? true
      : false = true;
    assert.ok(metadataCheck);

    type Symbols = Awaited<
      ReturnType<typeof client.adt.textelements.programs.source.symbols.get>
    >;
    const symbolsCheck: Symbols extends string ? true : false = true;
    assert.ok(symbolsCheck);

    assert.equal(typeof client.adt.textelements.programs.get, 'function');
    assert.equal(
      typeof client.adt.textelements.programs.source.symbols.get,
      'function',
    );
    assert.equal(
      typeof client.adt.textelements.programs.source.selections.get,
      'function',
    );
    assert.equal(
      typeof client.adt.textelements.programs.source.headings.get,
      'function',
    );
    assert.equal(
      (client.adt.textelements.programs as Record<string, unknown>)['put'],
      undefined,
    );
    assert.equal(
      (client.adt.textelements.programs as Record<string, unknown>)['lock'],
      undefined,
    );
  });
});
