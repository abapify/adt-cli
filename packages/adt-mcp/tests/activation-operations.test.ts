import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import { executePackageActivation } from '../src/lib/tools/activation-operations';
import type { ToolContext } from '../src/lib/types';

describe('shared activation operations', () => {
  it('preserves the no-inactive-objects package result without activation I/O', async () => {
    const fetchUrls: string[] = [];
    let activationPosts = 0;
    const client = {
      fetch: async (url: string) => {
        fetchUrls.push(url);
        return { objectReference: [] };
      },
      adt: {
        activation: {
          activate: {
            post: async () => {
              activationPosts++;
              return {};
            },
          },
        },
      },
    } as unknown as AdtClient;
    const ctx: ToolContext = {
      getClient: () => client,
    };

    const result = await executePackageActivation(
      ctx,
      {
        baseUrl: 'http://offline.invalid',
        packageName: 'zempty',
      },
      {},
    );

    assert.notEqual(result.isError, true);
    const text = (
      result.content as Array<{ type: string; text: string }> | undefined
    )?.[0]?.text;
    assert.deepEqual(JSON.parse(text ?? ''), {
      status: 'no_inactive_objects',
      packageName: 'ZEMPTY',
      message: 'No inactive objects found in this package',
    });
    assert.equal(activationPosts, 0);
    assert.equal(fetchUrls.length, 1);
    assert.match(fetchUrls[0] ?? '', /packageName=ZEMPTY/u);
  });
});
