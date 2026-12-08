import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  activationObjectDescriptor,
  executePackageActivation,
} from '../src/lib/tools/activation-operations';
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

  it('rejects empty object descriptor names and types', () => {
    assert.equal(
      activationObjectDescriptor.safeParse({
        objectName: '',
        objectType: 'CLAS',
      }).success,
      false,
    );
    assert.equal(
      activationObjectDescriptor.safeParse({
        objectName: 'ZCL_EXAMPLE',
        objectType: '',
      }).success,
      false,
    );
  });

  it('rejects inactive references without activation URIs before activation I/O', async () => {
    let activationPosts = 0;
    const client = {
      fetch: async () => ({
        objectReference: [{ name: 'ZBAD_REFERENCE', type: 'PROG' }],
      }),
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
        packageName: 'ZBAD',
      },
      {},
    );

    assert.equal(result.isError, true);
    const text = (
      result.content as Array<{ type: string; text: string }> | undefined
    )?.[0]?.text;
    assert.match(text ?? '', /without activation URIs/u);
    assert.equal(activationPosts, 0);
  });

  it('omits missing optional package reference metadata instead of sending empty attributes', async () => {
    let requestBody: unknown;
    const client = {
      fetch: async () => ({
        objectReference: [{ uri: '/sap/bc/adt/programs/programs/zexample' }],
      }),
      adt: {
        activation: {
          activate: {
            post: async (_params: unknown, body: unknown) => {
              requestBody = body;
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
        packageName: 'ZEXAMPLE',
      },
      {},
    );

    assert.notEqual(result.isError, true);
    assert.deepEqual(requestBody, {
      objectReferences: {
        objectReference: [{ uri: '/sap/bc/adt/programs/programs/zexample' }],
      },
    });
  });
});
