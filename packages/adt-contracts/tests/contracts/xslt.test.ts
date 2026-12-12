/**
 * XSLT/Simple Transformation contract scenarios.
 */

import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { createServer } from '@abapify/speci/rest/server';
import { transformation } from '../../src/schemas';
import {
  transformationsContract,
  TRANSFORMATIONS_COLLECTION,
} from '../../src/adt/xslt';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';

class TransformationScenario extends ContractScenario {
  readonly name = 'XSLT transformation';

  readonly operations: ContractOperation[] = [
    {
      name: 'get transformation metadata by lowercase encoded name',
      contract: () => transformationsContract.get('ZXSLT_SAMPLE'),
      method: 'GET',
      path: '/sap/bc/adt/xslt/transformations/zxslt_sample',
      headers: {
        Accept: 'application/vnd.sap.adt.transformations+xml',
      },
      response: {
        status: 200,
        schema: transformation,
        fixture: fixtures.xslt.single,
      },
    },
    {
      name: 'get namespaced transformation as one encoded path segment',
      contract: () => transformationsContract.get('/NS/ZXSLT_SAMPLE'),
      method: 'GET',
      path: '/sap/bc/adt/xslt/transformations/%2Fns%2Fzxslt_sample',
      headers: {
        Accept: 'application/vnd.sap.adt.transformations+xml',
      },
      response: {
        status: 200,
        schema: transformation,
      },
    },
  ];
}

describe('XSLT transformation contract scenarios', () => {
  const scenario = new TransformationScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('uses the evidenced collection path and exposes no write lifecycle', () => {
    expect(TRANSFORMATIONS_COLLECTION).toBe('/sap/bc/adt/xslt/transformations');
    for (const key of [
      'post',
      'put',
      'delete',
      'lock',
      'unlock',
      'activate',
    ] as const) {
      expect(transformationsContract).not.toHaveProperty(key);
    }
  });

  it('server route matching reaches real transformation object names', () => {
    const server = createServer({ transformations: transformationsContract });

    expect(
      server.match('GET', '/sap/bc/adt/xslt/transformations/zxslt_sample'),
    ).not.toBeNull();
    expect(
      server.match(
        'GET',
        '/sap/bc/adt/xslt/transformations/%2Fns%2Fzxslt_sample',
      ),
    ).not.toBeNull();
  });
});
