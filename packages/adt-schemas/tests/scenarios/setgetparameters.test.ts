import { describe, it, expect } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import {
  Scenario,
  checkScenarioFixture,
  type SchemaType,
} from './base/scenario';
import { setgetparameters } from '../../src/schemas/index';

/**
 * SET/GET parameter response wire shape. Fixture evidence is minimal XML
 * validated by the official SAP setgetparameters.xsd shape; it is not a live
 * capture and implies no public collection href. userValue/currentValue are
 * wire response state; schema coverage proves they parse without making them
 * repository state.
 */
class SetGetParametersScenario extends Scenario<typeof setgetparameters> {
  readonly schema = setgetparameters;
  readonly fixtures = [fixtures.setgetparameters.single];

  validateParsed(data: SchemaType<typeof setgetparameters>): void {
    const parameter = data.setGetParameter;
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
  }

  override validateBuilt(xml: string): void {
    expect(xml).toContain(
      'xmlns:par="http://www.sap.com/adt/setgetparameters"',
    );
    expect(xml).toContain('<par:setGetParameter');
    expect(xml).toContain('name="ZTEST_PARAM"');
    expect(xml).toContain('<par:userValue');
    expect(xml).toContain('value="user-state"');
  }
}

describe('SetGetParametersScenario', () => {
  const scenario = new SetGetParametersScenario();
  for (const fixture of scenario.fixtures) {
    it(fixture.path.replace('.xml', ''), async () => {
      await checkScenarioFixture(scenario, fixture);
    });
  }
});
