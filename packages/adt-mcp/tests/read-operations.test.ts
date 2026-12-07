import assert from 'node:assert/strict';
import { describe, it, vi } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import { fetchObjectStructure } from '../src/lib/tools/read-operations';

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
