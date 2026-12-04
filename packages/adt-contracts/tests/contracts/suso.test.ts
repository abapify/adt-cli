/**
 * Authorization Object Contract Scenarios
 */

import { describe, expect, it } from 'vitest';
import { authObject } from '../../src/schemas';
import {
  susoContract,
  type AuthorizationObjectResponse,
} from '../../src/adt/suso';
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
  '<?xml version="1.0" encoding="UTF-8"?><suso:suso xmlns:suso="http://www.sap.com/iam/suso" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZTEST_AUTH" adtcore:type="SUSO/B" adtcore:description="Test authorization object" adtcore:language="EN" adtcore:masterLanguage="EN"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/><suso:content><suso:objectClassName>TEST</suso:objectClassName><suso:objectClassDescription>Test class</suso:objectClassDescription><suso:abapLanguageVersion>standard</suso:abapLanguageVersion><suso:su22TraceFlag></suso:su22TraceFlag><suso:criticality></suso:criticality><suso:privileged></suso:privileged><suso:ownContext></suso:ownContext><suso:authFields><suso:authField><suso:name>ACTVT</suso:name><suso:description>Activity</suso:description><suso:activityField>true</suso:activityField><suso:searchHelp></suso:searchHelp><suso:disable>false</suso:disable></suso:authField></suso:authFields><suso:activities/><suso:activitiesExtensions/><suso:sia2References/><suso:sapnewRel/><suso:searchHelps/></suso:content></suso:suso>';

class SusoScenario extends ContractScenario {
  readonly name = 'Authorization Object';

  readonly operations: ContractOperation[] = [
    {
      name: 'get authorization object through a discovery-validated collection path',
      contract: () =>
        susoContract.get({
          collectionUri: '/sap/bc/adt/discovered/authobjects/',
          name: '/FIX/ZTEST_AUTH',
        }),
      method: 'GET',
      path: '/sap/bc/adt/discovered/authobjects/%2Ffix%2Fztest_auth',
      headers: {
        Accept: 'application/vnd.sap.adt.suso1+xml',
      },
      response: {
        status: 200,
        schema: authObject,
      },
    },
  ];
}

describe('Authorization Object Contract Scenarios', () => {
  const scenario = new SusoScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('exposes typed stable object and nested authorization metadata in parsed responses', async () => {
    const response = authObject.parse(
      schemaDerivedResponseXml,
    ) as AuthorizationObjectResponse;
    if (!('suso' in response)) {
      throw new Error('Expected authorization object root');
    }
    expect(response.suso.name).toBe('ZTEST_AUTH');
    expect(response.suso.type).toBe('SUSO/B');
    expect(response.suso.content.objectClassName).toBe('TEST');
    const authField = response.suso.content.authFields.authField;
    const fields = Array.isArray(authField)
      ? authField
      : authField
        ? [authField]
        : [];
    expect(fields.map((field) => field.name)).toEqual(['ACTVT']);
  });
});
