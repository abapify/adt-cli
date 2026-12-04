/**
 * BAdI / Enhancement Implementation (ENHO/XHH) contract scenarios
 *
 * Endpoint: /sap/bc/adt/enhancements/enhoxhh
 * Content-Type: application/vnd.sap.adt.enh.enhoxhh.v1+xml
 */

import { describe, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { badi } from '../../src/schemas';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';
import {
  enhoxhhContract,
  enhoxhhDiscoveryContract,
} from '../../src/adt/enhancements/enhoxhh';

class BadiScenario extends ContractScenario {
  readonly name = 'BAdI / ENHO Enhancement Implementations';

  readonly operations: ContractOperation[] = [
    {
      name: 'get discovery-mediated BAdI metadata',
      contract: () =>
        enhoxhhDiscoveryContract.get({
          collectionUri: '/sap/bc/adt/enhancements/enhoxhh',
          name: 'ZE_MOCK_BADI',
        }),
      method: 'GET',
      path: '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi',
      headers: {
        Accept:
          'application/vnd.sap.adt.enh.enhoxhh.v3+xml, application/vnd.sap.adt.enh.enhoxhh.v2+xml, application/vnd.sap.adt.enh.enhoxhh.v1+xml',
      },
      response: {
        status: 200,
        schema: badi,
        fixture: fixtures.enhancements.enhoxhh.single,
      },
    },
    {
      name: 'get BAdI metadata',
      contract: () => enhoxhhContract.get('ZE_MOCK_BADI'),
      method: 'GET',
      path: '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi',
      headers: {
        Accept:
          'application/vnd.sap.adt.enh.enhoxhh.v3+xml, application/vnd.sap.adt.enh.enhoxhh.v2+xml, application/vnd.sap.adt.enh.enhoxhh.v1+xml',
      },
      response: {
        status: 200,
        schema: badi,
        fixture: fixtures.enhancements.enhoxhh.single,
      },
    },
    {
      name: 'create BAdI',
      contract: () => enhoxhhContract.post(),
      method: 'POST',
      path: '/sap/bc/adt/enhancements/enhoxhh',
      headers: {
        Accept: 'application/vnd.sap.adt.enh.enhoxhh.v1+xml',
        'Content-Type': 'application/vnd.sap.adt.enh.enhoxhh.v1+xml',
      },
      body: { schema: badi },
      response: { status: 200, schema: badi },
    },
    {
      name: 'update BAdI metadata',
      contract: () =>
        enhoxhhContract.put('ZE_MOCK_BADI', { lockHandle: 'LH-UPDATE' }),
      method: 'PUT',
      path: '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi',
      headers: {
        Accept: 'application/vnd.sap.adt.enh.enhoxhh.v1+xml',
        'Content-Type': 'application/vnd.sap.adt.enh.enhoxhh.v1+xml',
      },
      query: { lockHandle: 'LH-UPDATE' },
      body: { schema: badi },
      response: { status: 200, schema: badi },
    },
    {
      name: 'delete BAdI',
      contract: () =>
        enhoxhhContract.delete('ZE_MOCK_BADI', { corrNr: 'DEVK900001' }),
      method: 'DELETE',
      path: '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi',
      query: { corrNr: 'DEVK900001' },
    },
    {
      name: 'get BAdI source',
      contract: () => enhoxhhContract.source.main.get('ZE_MOCK_BADI'),
      method: 'GET',
      path: '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi/source/main',
      headers: { Accept: 'text/plain' },
    },
    {
      name: 'put BAdI source with lock handle',
      contract: () =>
        enhoxhhContract.source.main.put('ZE_MOCK_BADI', {
          lockHandle: 'LH-XYZ',
        }),
      method: 'PUT',
      path: '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi/source/main',
      headers: { 'Content-Type': 'text/plain' },
      query: { lockHandle: 'LH-XYZ' },
    },
    {
      name: 'lock BAdI',
      contract: () =>
        enhoxhhContract.lock('ZE_MOCK_BADI', { accessMode: 'MODIFY' }),
      method: 'POST',
      path: '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi',
      query: { _action: 'LOCK', accessMode: 'MODIFY' },
    },
  ];
}

describe('BAdI / Enhancement Implementation (ENHO/XHH) contract scenarios', () => {
  describe('BAdI / ENHO Enhancement Implementations', () => {
    const scenario = new BadiScenario();
    for (const op of scenario.operations) {
      it(op.name, async () => {
        await checkContractOperation(op);
      });
    }
  });
});
