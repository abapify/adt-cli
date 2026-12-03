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
    const metadataNotNever: [Metadata] extends [never] ? false : true = true;
    const metadataFieldCheck: Metadata['textElement'] extends {
      name?: unknown;
    }
      ? true
      : false = true;
    assert.ok(metadataCheck);
    assert.ok(metadataNotNever);
    assert.ok(metadataFieldCheck);

    type Symbols = Awaited<
      ReturnType<typeof client.adt.textelements.programs.source.symbols.get>
    >;
    const symbolsCheck: Symbols extends string ? true : false = true;
    const symbolsNotNever: [Symbols] extends [never] ? false : true = true;
    assert.ok(symbolsCheck);
    assert.ok(symbolsNotNever);

    type Selections = Awaited<
      ReturnType<typeof client.adt.textelements.programs.source.selections.get>
    >;
    type Headings = Awaited<
      ReturnType<typeof client.adt.textelements.programs.source.headings.get>
    >;
    const selectionsNotNever: [Selections] extends [never] ? false : true =
      true;
    const headingsNotNever: [Headings] extends [never] ? false : true = true;
    const selectionsCheck: Selections extends string ? true : false = true;
    const headingsCheck: Headings extends string ? true : false = true;
    assert.ok(selectionsNotNever);
    assert.ok(headingsNotNever);
    assert.ok(selectionsCheck);
    assert.ok(headingsCheck);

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
