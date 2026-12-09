import assert from 'node:assert/strict';
import { describe, it, vi } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  executeDiscoveryRead,
  executeSystemInfoRead,
  fetchObjectStructure,
} from '../src/lib/tools/read-operations';
import type { ToolContext } from '../src/lib/types';

describe('fetchObjectStructure', () => {
  it('passes namespaced typed object names as one encoded URI segment', async () => {
    const objectstructure = vi.fn().mockResolvedValue({ ok: true });
    const client = {
      adt: {
        functions: {
          groups: { objectstructure },
        },
      },
    } as unknown as AdtClient;

    await fetchObjectStructure(client, '/ACME/Z_FG', 'FUGR');

    assert.deepEqual(objectstructure.mock.calls[0], ['%2Facme%2Fz_fg', {}]);
  });
});

describe('shared administration read operations', () => {
  it('preserves the exact discovery error prefix', async () => {
    const client = {
      adt: {
        discovery: {
          getDiscovery: async () => {
            throw new Error('discovery boom');
          },
        },
      },
    } as unknown as AdtClient;
    const ctx: ToolContext = { getClient: () => client };

    const result = await executeDiscoveryRead(
      ctx,
      { baseUrl: 'http://sap.example' },
      {},
    );

    assert.equal(result.isError, true);
    assert.match(
      result.content[0]?.text ?? '',
      /^Discovery failed: discovery boom/u,
    );
  });

  it('preserves the exact system-info error prefix', async () => {
    const client = {
      adt: {
        core: {
          http: {
            sessions: {
              getSession: async () => {
                throw new Error('system boom');
              },
            },
          },
        },
      },
    } as unknown as AdtClient;
    const ctx: ToolContext = { getClient: () => client };

    const result = await executeSystemInfoRead(
      ctx,
      { baseUrl: 'http://sap.example', scope: 'session' },
      {},
    );

    assert.equal(result.isError, true);
    assert.match(
      result.content[0]?.text ?? '',
      /^System info failed: system boom/u,
    );
  });
});
