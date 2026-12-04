/**
 * Discovery type inference for the current client.adt contract surface.
 * If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import type { DiscoveryResponse } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

describe('Discovery Type Inference', () => {
  it('infers the typed discovery response through client.adt', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Actual = Awaited<ReturnType<typeof client.adt.discovery.getDiscovery>>;
    const responseCheck: Actual extends DiscoveryResponse ? true : false = true;
    const responseNotNever: [Actual] extends [never] ? false : true = true;

    const mockDiscovery: DiscoveryResponse = {
      service: {
        workspace: [
          {
            title: 'Test Workspace',
            collection: [
              {
                href: '/test',
                title: 'Test Collection',
                accept: ['application/xml'],
                category: [
                  {
                    term: 'test',
                    scheme: 'http://example.com/scheme',
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    assert.ok(responseCheck);
    assert.ok(responseNotNever);
    assert.strictEqual(
      mockDiscovery.service.workspace?.[0]?.title,
      'Test Workspace',
    );
    assert.equal(typeof client.adt.discovery.getDiscovery, 'function');
  });
});
