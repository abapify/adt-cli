/**
 * SET/GET Parameter Contract Scenarios
 */

import { describe, expect, it } from 'vitest';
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

/**
 * Schema-derived evidence kept local to tests: this is not represented as a
 * live SAP capture or centralized response fixture.
 */
const schemaDerivedResponseXml =
  '<?xml version="1.0" encoding="UTF-8"?><par:setGetParameter xmlns:par="http://www.sap.com/adt/setgetparameters" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZTEST_PARAM" adtcore:type="PARA/R" adtcore:description="Test parameter" adtcore:language="EN" adtcore:masterLanguage="EN" adtcore:responsible="TESTER" adtcore:masterSystem="TST"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/><par:userValue par:value="user-state" par:isVisible="true" par:isEditable="false"/><par:currentValue par:value="current-state" par:isVisible="true" par:isEditable="false"/></par:setGetParameter>';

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
      schemaDerivedResponseXml,
    ) as SetGetParameterResponse;
    expect(response.setGetParameter.name).toBe('ZTEST_PARAM');
    expect(response.setGetParameter.userValue.value).toBe('user-state');
    expect(response.setGetParameter.currentValue.isEditable).toBe(false);
  });
});
