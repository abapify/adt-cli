/**
 * XSLT/Simple Transformation contract scenarios.
 */

import { describe, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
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
    expectEvidenceOnlyCollection();
  });
});

function expectEvidenceOnlyCollection(): void {
  if (TRANSFORMATIONS_COLLECTION !== '/sap/bc/adt/xslt/transformations') {
    throw new Error('Transformation collection path drifted from evidence');
  }
  for (const key of [
    'post',
    'put',
    'delete',
    'lock',
    'unlock',
    'activate',
  ] as const) {
    if (key in transformationsContract) {
      throw new Error(`Transformation contract unexpectedly exposes ${key}`);
    }
  }
}
