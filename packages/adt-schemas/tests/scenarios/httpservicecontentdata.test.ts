import { describe, it, expect } from 'vitest';
import { httpServiceContentData } from '../../src/schemas/index';

/**
 * Minimal schema-valid response evidence derived from the official SAP
 * HTTP-service contentData.xsd. It is deliberately local test evidence, not a
 * live SAP capture and not centralized fixture evidence.
 */
const schemaDerivedResponseXml =
  '<?xml version="1.0" encoding="UTF-8"?><http:abap xmlns:http="http://www.sap.com/uc_object_type_group/http/abapxml" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZTEST_SICF000000000000000000" adtcore:type="HTTP" adtcore:description="Test HTTP service" adtcore:language="EN" adtcore:masterLanguage="EN" adtcore:responsible="TESTER" adtcore:masterSystem="TST" http:handler_servicehandler="ZCL_TEST_HANDLER" http:handler_serviceorder="1" http:header_parent="PARENTGUID" http:header_canonicalurl="/sap/bc/ztest" http:header_icf_name="ZTEST" http:header_icfparguid="PARENTGUID" http:text_lang="EN" http:text_shorttext="Test HTTP service"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/></http:abap>';

describe('httpServiceContentData schema', () => {
  it('parses, builds, and round-trips the schema-derived wire shape', () => {
    const parsed = httpServiceContentData.parse(schemaDerivedResponseXml);
    if (!('abap' in parsed)) {
      throw new Error('Expected HTTP service root');
    }
    const object = parsed.abap;

    expect(object.name).toBe('ZTEST_SICF000000000000000000');
    expect(object.type).toBe('HTTP');
    expect(object.description).toBe('Test HTTP service');
    expect(object.language).toBe('EN');
    expect(object.masterLanguage).toBe('EN');
    expect(object.packageRef?.name).toBe('ZTEST_PACKAGE');
    expect(object.handler_servicehandler).toBe('ZCL_TEST_HANDLER');
    expect(object.handler_serviceorder).toBe('1');
    expect(object.header_parent).toBe('PARENTGUID');
    expect(object.header_canonicalurl).toBe('/sap/bc/ztest');
    expect(object.header_icf_name).toBe('ZTEST');
    expect(object.header_icfparguid).toBe('PARENTGUID');
    expect(object.text_lang).toBe('EN');
    expect(object.text_shorttext).toBe('Test HTTP service');

    const built = httpServiceContentData.build(parsed);
    expect(built).toContain(
      'xmlns:http="http://www.sap.com/uc_object_type_group/http/abapxml"',
    );
    expect(built).toContain('<http:abap');
    expect(built).toContain('adtcore:name="ZTEST_SICF000000000000000000"');
    expect(built).toContain('http:handler_servicehandler="ZCL_TEST_HANDLER"');
    expect(built).toContain('http:header_canonicalurl="/sap/bc/ztest"');
    expect(built).toContain('http:text_shorttext="Test HTTP service"');
    expect(
      httpServiceContentData.build(httpServiceContentData.parse(built)),
    ).toBe(built);
  });
});
