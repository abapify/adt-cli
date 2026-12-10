import { describe, it, expect } from 'vitest';
import { authDefault } from '../../src/schemas/index';

/**
 * Minimal schema-valid response evidence derived from the official SAP
 * authDefault.xsd. It is deliberately local test evidence, not a live SAP
 * capture and not centralized fixture evidence. Classic CTS `R3TR SUSH`
 * keys pad the service name to 30 characters with internal ASCII spaces
 * before the two-character type suffix.
 */
const schemaDerivedResponseXml =
  '<?xml version="1.0" encoding="UTF-8"?><sush:sush xmlns:sush="http://www.sap.com/iam/sush" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZFM_DEMO_AUTH                 RF" adtcore:type="SUSH" adtcore:description="Test authorization default" adtcore:language="EN" adtcore:masterLanguage="EN" adtcore:responsible="TESTER" adtcore:masterSystem="TST"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/><sush:content><sush:name>ZFM_DEMO_AUTH</sush:name><sush:type>RF</sush:type><sush:programID></sush:programID><sush:objectType></sush:objectType><sush:serviceType></sush:serviceType><sush:service></sush:service><sush:maintenanceMode>manual</sush:maintenanceMode><sush:abapLanguageVersion>standard</sush:abapLanguageVersion><sush:displayName>Demo authorization default</sush:displayName><sush:noDefaults></sush:noDefaults><sush:authObjects><sush:authObject><sush:objectName>S_DEMO_A</sush:objectName><sush:objectText>Demo authorization object</sush:objectText><sush:checkIndicator>X</sush:checkIndicator><sush:proposalStatus></sush:proposalStatus><sush:package></sush:package><sush:component></sush:component><sush:checkFlag>X</sush:checkFlag><sush:maintenanceStatus>defaultWithValues</sush:maintenanceStatus><sush:authFields><sush:authField><sush:fieldName>ACTVT</sush:fieldName><sush:fieldValueString></sush:fieldValueString><sush:disable>false</sush:disable><sush:variable></sush:variable><sush:authDefaultValues><sush:authDefaultValue><sush:fieldName>ACTVT</sush:fieldName><sush:low>01</sush:low><sush:high></sush:high></sush:authDefaultValue><sush:authDefaultValue><sush:fieldName>ACTVT</sush:fieldName><sush:low>02</sush:low><sush:high></sush:high></sush:authDefaultValue></sush:authDefaultValues></sush:authField><sush:authField><sush:fieldName>DEMOFLD</sush:fieldName><sush:fieldValueString></sush:fieldValueString><sush:disable>false</sush:disable><sush:variable></sush:variable><sush:authDefaultValues/></sush:authField></sush:authFields></sush:authObject></sush:authObjects></sush:content></sush:sush>';

describe('authDefault schema', () => {
  it('parses, builds, and round-trips the schema-derived wire shape', () => {
    const parsed = authDefault.parse(schemaDerivedResponseXml);
    if (!('sush' in parsed)) {
      throw new Error('Expected authorization default root');
    }
    const object = parsed.sush;

    expect(object.name).toBe('ZFM_DEMO_AUTH                 RF');
    expect(object.type).toBe('SUSH');
    expect(object.description).toBe('Test authorization default');
    expect(object.language).toBe('EN');
    expect(object.masterLanguage).toBe('EN');
    expect(object.packageRef?.name).toBe('ZTEST_PACKAGE');
    expect(object.content.displayName).toBe('Demo authorization default');
    expect(object.content.name).toBe('ZFM_DEMO_AUTH');
    expect(object.content.type).toBe('RF');
    const authObject = object.content.authObjects.authObject;
    expect(Array.isArray(authObject)).toBe(true);
    const objects = authObject ?? [];
    expect(objects.map((entry) => entry.objectName)).toEqual(['S_DEMO_A']);
    expect(objects[0]?.checkFlag).toBe('X');
    const authField = objects[0]?.authFields.authField ?? [];
    const fields = Array.isArray(authField) ? authField : [authField];
    expect(fields.map((field) => field.fieldName)).toEqual([
      'ACTVT',
      'DEMOFLD',
    ]);
    const defaultValue = fields[0]?.authDefaultValues.authDefaultValue ?? [];
    const values = Array.isArray(defaultValue) ? defaultValue : [defaultValue];
    expect(values.map((value) => value.low)).toEqual(['01', '02']);

    const built = authDefault.build(parsed);
    expect(built).toContain('xmlns:sush="http://www.sap.com/iam/sush"');
    expect(built).toContain('<sush:sush');
    expect(built).toContain('name="ZFM_DEMO_AUTH                 RF"');
    expect(built).toContain(
      '<sush:displayName>Demo authorization default</sush:displayName>',
    );
    expect(built).toContain('<sush:low>01</sush:low>');
    expect(authDefault.build(authDefault.parse(built))).toBe(built);
  });
});
