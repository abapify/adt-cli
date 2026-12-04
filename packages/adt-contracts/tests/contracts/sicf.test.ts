/**
 * HTTP Service (SICF) Contract Scenarios
 */

import { describe, expect, it } from 'vitest';
import { httpServiceContentData } from '../../src/schemas';
import { sicfContract, type HttpServiceResponse } from '../../src/adt/sicf';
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
  '<?xml version="1.0" encoding="UTF-8"?><http:abap xmlns:http="http://www.sap.com/uc_object_type_group/http/abapxml" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZTEST_SICF000000000000000000" adtcore:type="HTTP" adtcore:description="Test HTTP service" adtcore:language="EN" adtcore:masterLanguage="EN" http:handler_servicehandler="ZCL_TEST_HANDLER" http:handler_serviceorder="1" http:header_parent="PARENTGUID" http:header_canonicalurl="/sap/bc/ztest" http:header_icf_name="ZTEST" http:header_icfparguid="PARENTGUID" http:text_lang="EN" http:text_shorttext="Test HTTP service"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/></http:abap>';

class SicfScenario extends ContractScenario {
  readonly name = 'HTTP Service (SICF)';

  readonly operations: ContractOperation[] = [
    {
      name: 'get HTTP service through a discovery-validated collection path',
      contract: () =>
        sicfContract.get({
          collectionUri: '/sap/bc/adt/discovered/httpservices/',
          name: 'ZTEST_SICF000000000000000000',
        }),
      method: 'GET',
      path: '/sap/bc/adt/discovered/httpservices/ztest_sicf000000000000000000',
      headers: {
        Accept: 'application/vnd.sap.adt.uconn.http.v1+xml',
      },
      response: {
        status: 200,
        schema: httpServiceContentData,
      },
    },
  ];
}

describe('HTTP Service (SICF) Contract Scenarios', () => {
  const scenario = new SicfScenario();
  for (const op of scenario.operations) {
    it(op.name, async () => {
      await checkContractOperation(op);
    });
  }

  it('exposes typed stable object and HTTP-service metadata in parsed responses', async () => {
    const response = httpServiceContentData.parse(
      schemaDerivedResponseXml,
    ) as HttpServiceResponse;
    if (!('abap' in response)) {
      throw new Error('Expected HTTP service root');
    }
    expect(response.abap.name).toBe('ZTEST_SICF000000000000000000');
    expect(response.abap.type).toBe('HTTP');
    expect(response.abap.header_icf_name).toBe('ZTEST');
    expect(response.abap.header_icfparguid).toBe('PARENTGUID');
    expect(response.abap.header_parent).toBe('PARENTGUID');
    expect(response.abap.header_canonicalurl).toBe('/sap/bc/ztest');
    expect(response.abap.handler_servicehandler).toBe('ZCL_TEST_HANDLER');
    expect(response.abap.handler_serviceorder).toBe('1');
    expect(response.abap.text_lang).toBe('EN');
    expect(response.abap.text_shorttext).toBe('Test HTTP service');
  });
});
