/**
 * Knowledge Transfer Document (SKTD/KTD) contract scenarios
 *
 * The KTD ADT plugin does not publish a static collection route: the
 * collection href is discovery-resolved by the caller and the contract only
 * appends the object name. These scenarios assert the GET descriptor:
 * encoded object path, the complete versioned Accept header, and the
 * responses[200] schema binding.
 */

import { describe, it } from 'vitest';
import { ktdContract } from '../../src/adt/ktd';
import { ktdObject } from '../../src/schemas';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';

const KTD_ACCEPT =
  'application/vnd.sap.adt.sktdv2+xml, application/vnd.sap.adt.sktd+xml;q=0.9, application/xml;q=0.8';

class KtdScenario extends ContractScenario {
  readonly name = 'Knowledge Transfer Documents (KTD)';

  readonly operations: ContractOperation[] = [
    {
      name: 'get KTD document descriptor',
      contract: () =>
        ktdContract.get({
          collectionUri: '/sap/bc/adt/ktd/documents',
          name: 'ZKTD_DEMO_DOC',
        }),
      method: 'GET',
      path: '/sap/bc/adt/ktd/documents/zktd_demo_doc',
      headers: { Accept: KTD_ACCEPT },
      response: { status: 200, schema: ktdObject },
    },
    {
      name: 'encodes a namespaced KTD object name as one path segment',
      contract: () =>
        ktdContract.get({
          collectionUri: '/sap/bc/adt/ktd/documents',
          name: '/NS/ZKTD_DEMO',
        }),
      method: 'GET',
      path: '/sap/bc/adt/ktd/documents/%2Fns%2Fzktd_demo',
      headers: { Accept: KTD_ACCEPT },
      response: { status: 200, schema: ktdObject },
    },
    {
      name: 'normalizes a trailing slash on the discovery-resolved collection',
      contract: () =>
        ktdContract.get({
          collectionUri: '/sap/bc/adt/ktd/documents/',
          name: 'ZKTD_DEMO_DOC',
        }),
      method: 'GET',
      path: '/sap/bc/adt/ktd/documents/zktd_demo_doc',
      headers: { Accept: KTD_ACCEPT },
      response: { status: 200, schema: ktdObject },
    },
  ];
}

describe('Knowledge Transfer Document (KTD) contract scenarios', () => {
  describe('Knowledge Transfer Documents (KTD)', () => {
    const scenario = new KtdScenario();
    for (const op of scenario.operations) {
      it(op.name, async () => {
        await checkContractOperation(op);
      });
    }
  });
});
