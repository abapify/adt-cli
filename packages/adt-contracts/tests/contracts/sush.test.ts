/**
 * Authorization Default Contract Scenarios
 */

import { describe, expect, it } from 'vitest';
import { authDefault } from '../../src/schemas';
import {
  sushContract,
  type AuthorizationDefaultResponse,
} from '../../src/adt/sush';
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
  '<?xml version="1.0" encoding="UTF-8"?><sush:sush xmlns:sush="http://www.sap.com/iam/sush" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZFM_DEMO_AUTH                 RF" adtcore:type="SUSH" adtcore:description="Test authorization default" adtcore:language="EN" adtcore:masterLanguage="EN"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/><sush:content><sush:name>ZFM_DEMO_AUTH</sush:name><sush:type>RF</sush:type><sush:programID></sush:programID><sush:objectType></sush:objectType><sush:serviceType></sush:serviceType><sush:service></sush:service><sush:maintenanceMode>manual</sush:maintenanceMode><sush:abapLanguageVersion>standard</sush:abapLanguageVersion><sush:displayName>Demo authorization default</sush:displayName><sush:noDefaults></sush:noDefaults><sush:authObjects><sush:authObject><sush:objectName>S_DEMO_A</sush:objectName><sush:objectText>Demo authorization object</sush:objectText><sush:checkIndicator>X</sush:checkIndicator><sush:proposalStatus></sush:proposalStatus><sush:package></sush:package><sush:component></sush:component><sush:checkFlag>X</sush:checkFlag><sush:maintenanceStatus>defaultWithValues</sush:maintenanceStatus><sush:authFields><sush:authField><sush:fieldName>ACTVT</sush:fieldName><sush:fieldValueString></sush:fieldValueString><sush:disable>false</sush:disable><sush:variable></sush:variable><sush:authDefaultValues><sush:authDefaultValue><sush:fieldName>ACTVT</sush:fieldName><sush:low>01</sush:low><sush:high></sush:high></sush:authDefaultValue></sush:authDefaultValues></sush:authField></sush:authFields></sush:authObject></sush:authObjects></sush:content></sush:sush>';

class SushScenario extends ContractScenario {
  readonly name = 'Authorization Default';

  readonly operations: ContractOperation[] = [
    {
      name: 'get authorization default through a discovery-validated collection path',
      contract: () =>
        sushContract.get({
          collectionUri: '/sap/bc/adt/discovered/sush/',
          name: 'ZDEMO_SUSH',
        }),
      method: 'GET',
      path: '/sap/bc/adt/discovered/sush/zdemo_sush',
      headers: {
        Accept: 'application/vnd.sap.adt.blues.v1+xml, application/xml',
      },
      response: {
        status: 200,
        schema: authDefault,
      },
    },
  ];
}

describe('Authorization Default Contract Scenarios', () => {
  const scenario = new SushScenario();

  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('exposes typed stable object and nested authorization metadata in parsed responses', async () => {
    const response = authDefault.parse(
      schemaDerivedResponseXml,
    ) as AuthorizationDefaultResponse;
    if (!('sush' in response)) {
      throw new Error('Expected authorization default root');
    }
    expect(response.sush.name).toBe('ZFM_DEMO_AUTH                 RF');
    expect(response.sush.type).toBe('SUSH');
    expect(response.sush.content.displayName).toBe(
      'Demo authorization default',
    );
    const authObject = response.sush.content.authObjects.authObject;
    const objects = authObject ?? [];
    expect(objects.map((object) => object.objectName)).toEqual(['S_DEMO_A']);
    expect(objects[0]?.checkFlag).toBe('X');
    const authField = objects[0]?.authFields.authField ?? [];
    const fields = Array.isArray(authField) ? authField : [authField];
    expect(fields.map((field) => field.fieldName)).toEqual(['ACTVT']);
    const defaultValue = fields[0]?.authDefaultValues.authDefaultValue ?? [];
    const values = Array.isArray(defaultValue) ? defaultValue : [defaultValue];
    expect(values.map((value) => value.low)).toEqual(['01']);
  });
});
