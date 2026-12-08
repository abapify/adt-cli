import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import { executeSyntaxCheck } from '../src/lib/tools/quality-operations';
import type { ToolContext } from '../src/lib/types';

interface PostedCheckrunBody {
  checkObjectList?: {
    checkObject?: Array<{ uri?: string; version?: string }>;
  };
}

function syntaxFixtureClient(
  posted: PostedCheckrunBody[],
  response: unknown = { checkRunReports: { checkReport: [] } },
): AdtClient {
  // Structural test double for exactly the contract endpoint used by the
  // operation. No HTTP or SAP I/O occurs in this unit test.
  const client = {
    adt: {
      checkruns: {
        checkObjects: {
          post: async (body: PostedCheckrunBody) => {
            posted.push(body);
            return response;
          },
        },
      },
    },
  };
  return client as unknown as AdtClient;
}

function contextFor(client: AdtClient): ToolContext {
  return { getClient: () => client };
}

describe('quality operations', () => {
  it('uses active as the operational syntax-check default version', async () => {
    const posted: PostedCheckrunBody[] = [];
    const result = await executeSyntaxCheck(
      contextFor(syntaxFixtureClient(posted)),
      {
        baseUrl: 'http://fixture.invalid',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
      {},
    );

    assert.notEqual(result.isError, true);
    assert.deepEqual(posted, [
      {
        checkObjectList: {
          checkObject: [
            {
              uri: '/sap/bc/adt/oo/classes/zcl_example',
              version: 'active',
            },
          ],
        },
      },
    ]);
  });

  it('passes exact inactive and new syntax-check versions to the typed contract body', async () => {
    for (const version of ['inactive', 'new'] as const) {
      const posted: PostedCheckrunBody[] = [];
      const result = await executeSyntaxCheck(
        contextFor(syntaxFixtureClient(posted)),
        {
          baseUrl: 'http://fixture.invalid',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
          version,
        },
        {},
      );

      assert.notEqual(result.isError, true);
      assert.equal(
        posted[0]?.checkObjectList?.checkObject?.[0]?.version,
        version,
      );
    }
  });

  it('summarizes single-object check messages from type or category severity', async () => {
    const response = {
      checkRunReports: {
        checkReport: [
          { checkMessageList: { checkMessage: { type: 'W' } } },
          { checkMessageList: { checkMessage: { category: 'A' } } },
        ],
      },
    };
    const result = await executeSyntaxCheck(
      contextFor(syntaxFixtureClient([], response)),
      {
        baseUrl: 'http://fixture.invalid',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
      {},
    );

    assert.notEqual(result.isError, true);
    const payload = JSON.parse(result.content[0]?.text ?? '{}') as {
      hasErrors?: boolean;
      hasWarnings?: boolean;
    };
    assert.equal(payload.hasErrors, true);
    assert.equal(payload.hasWarnings, true);
  });
});
