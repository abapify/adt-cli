import { describe, it, expect } from 'vitest';
import { authObject } from '../../src/schemas/index';

/**
 * Minimal schema-valid response evidence derived from the official SAP
 * authObject.xsd. It is deliberately local test evidence, not a live SAP
 * capture and not centralized fixture evidence.
 */
const schemaDerivedResponseXml =
  '<?xml version="1.0" encoding="UTF-8"?><suso:suso xmlns:suso="http://www.sap.com/iam/suso" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZTEST_AUTH" adtcore:type="SUSO/B" adtcore:description="Test authorization object" adtcore:language="EN" adtcore:masterLanguage="EN" adtcore:responsible="TESTER" adtcore:masterSystem="TST"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/><suso:content><suso:objectClassName>TEST</suso:objectClassName><suso:objectClassDescription>Test class</suso:objectClassDescription><suso:abapLanguageVersion>standard</suso:abapLanguageVersion><suso:su22TraceFlag></suso:su22TraceFlag><suso:criticality></suso:criticality><suso:privileged></suso:privileged><suso:ownContext></suso:ownContext><suso:authFields><suso:authField><suso:name>ACTVT</suso:name><suso:description>Activity</suso:description><suso:activityField>true</suso:activityField><suso:searchHelp></suso:searchHelp><suso:disable>false</suso:disable></suso:authField><suso:authField><suso:name>OBJECT</suso:name><suso:description>Object</suso:description><suso:activityField>false</suso:activityField><suso:searchHelp></suso:searchHelp><suso:disable>false</suso:disable></suso:authField></suso:authFields><suso:activities/><suso:activitiesExtensions/><suso:sia2References/><suso:sapnewRel/><suso:searchHelps/></suso:content></suso:suso>';

describe('authObject schema', () => {
  it('parses, builds, and round-trips the schema-derived wire shape', () => {
    const parsed = authObject.parse(schemaDerivedResponseXml);
    if (!('suso' in parsed)) {
      throw new Error('Expected authorization object root');
    }
    const object = parsed.suso;

    expect(object.name).toBe('ZTEST_AUTH');
    expect(object.type).toBe('SUSO/B');
    expect(object.description).toBe('Test authorization object');
    expect(object.language).toBe('EN');
    expect(object.masterLanguage).toBe('EN');
    expect(object.packageRef?.name).toBe('ZTEST_PACKAGE');
    expect(object.content.objectClassName).toBe('TEST');
    const authField = object.content.authFields.authField;
    expect(Array.isArray(authField)).toBe(true);
    expect(
      Array.isArray(authField)
        ? authField.map((field) => field.name)
        : undefined,
    ).toEqual(['ACTVT', 'OBJECT']);

    const built = authObject.build(parsed);
    expect(built).toContain('xmlns:suso="http://www.sap.com/iam/suso"');
    expect(built).toContain('<suso:suso');
    expect(built).toContain('name="ZTEST_AUTH"');
    expect(built).toContain(
      '<suso:objectClassName>TEST</suso:objectClassName>',
    );
    expect(built).toContain('<suso:name>ACTVT</suso:name>');
    expect(authObject.build(authObject.parse(built))).toBe(built);
  });
});
