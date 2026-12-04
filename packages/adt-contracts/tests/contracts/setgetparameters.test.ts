/**
 * SET/GET Parameter Contract Scenarios
 */

import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { setgetparameters } from '../../src/schemas';
import {
  setgetparametersContract,
  type SetGetParameterResponse,
} from '../../src/adt/setgetparameters';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';

class SetGetParametersScenario extends ContractScenario {
  readonly name = 'SET/GET Parameter';

  readonly operations: ContractOperation[] = [
    {
      name: 'get parameter through a discovery-validated collection path',
      contract: () =>
        setgetparametersContract.get({
          collectionUri: '/sap/bc/adt/discovered/parameters/',
          name: '/FIX/TEST_PARAM',
        }),
      method: 'GET',
      path: '/sap/bc/adt/discovered/parameters/%2Ffix%2Ftest_param',
      headers: {
        Accept: 'application/vnd.sap.adt.setgetparameters.v1+xml',
      },
      response: {
        status: 200,
        schema: setgetparameters,
        fixture: fixtures.setgetparameters.single,
      },
    },
  ];
}

describe('SET/GET Parameter Contract Scenarios', () => {
  const scenario = new SetGetParametersScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('exposes typed stable metadata and session-state fields in parsed responses', async () => {
    const response = setgetparameters.parse(
      await fixtures.setgetparameters.single.load(),
    ) as SetGetParameterResponse;
    expect(response.setGetParameter.name).toBe('ZTEST_PARAM');
    expect(response.setGetParameter.userValue.value).toBe('user-state');
    expect(response.setGetParameter.currentValue.isEditable).toBe(false);
  });
});
