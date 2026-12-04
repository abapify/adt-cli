import { describe, it, expect } from 'vitest';
import { setgetparameters } from '../../src/schemas/index';

/**
 * Minimal schema-valid response evidence derived from the official SAP
 * setgetparameters.xsd. It is deliberately local test evidence, not a live
 * SAP capture and not centralized fixture evidence. userValue/currentValue are
 * wire response state; schema coverage proves they parse without making them
 * repository state.
 */
const schemaDerivedResponseXml =
  '<?xml version="1.0" encoding="UTF-8"?><par:setGetParameter xmlns:par="http://www.sap.com/adt/setgetparameters" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZTEST_PARAM" adtcore:type="PARA/R" adtcore:description="Test parameter" adtcore:language="EN" adtcore:masterLanguage="EN" adtcore:responsible="TESTER" adtcore:masterSystem="TST"><adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/><par:userValue par:value="user-state" par:isVisible="true" par:isEditable="false"/><par:currentValue par:value="current-state" par:isVisible="true" par:isEditable="false"/></par:setGetParameter>';

describe('setgetparameters schema', () => {
  it('parses, builds, and round-trips the schema-derived wire shape', () => {
    const parsed = setgetparameters.parse(schemaDerivedResponseXml);
    const parameter = parsed.setGetParameter;

    expect(parameter).toBeDefined();
    expect(parameter.name).toBe('ZTEST_PARAM');
    expect(parameter.type).toBe('PARA/R');
    expect(parameter.description).toBe('Test parameter');
    expect(parameter.language).toBe('EN');
    expect(parameter.masterLanguage).toBe('EN');
    expect(parameter.packageRef?.name).toBe('ZTEST_PACKAGE');
    expect(parameter.userValue).toEqual({
      value: 'user-state',
      isVisible: true,
      isEditable: false,
    });
    expect(parameter.currentValue).toEqual({
      value: 'current-state',
      isVisible: true,
      isEditable: false,
    });

    const built = setgetparameters.build(parsed);
    expect(built).toContain(
      'xmlns:par="http://www.sap.com/adt/setgetparameters"',
    );
    expect(built).toContain('<par:setGetParameter');
    expect(built).toContain('name="ZTEST_PARAM"');
    expect(built).toContain('<par:userValue');
    expect(built).toContain('value="user-state"');
    expect(setgetparameters.build(setgetparameters.parse(built))).toBe(built);
  });
});
