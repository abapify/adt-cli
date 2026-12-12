import { describe, it, expect } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import {
  Scenario,
  checkScenarioFixture,
  type SchemaType,
} from './base/scenario';
import { transformation } from '../../src/schemas/index';

/**
 * XSLT/Simple Transformation response — GET /sap/bc/adt/xslt/transformations/{name}.
 * The fixture is synthetic/schema-shaped evidence, not a live SAP capture.
 */
class TransformationScenario extends Scenario<typeof transformation> {
  readonly schema = transformation;
  readonly fixtures = [fixtures.xslt.single];

  validateParsed(data: SchemaType<typeof transformation>): void {
    const object = data.transformation;
    expect(object).toBeDefined();
    expect(object.name).toBe('ZXSLT_SAMPLE');
    expect(object.type).toBe('XSLT/VT');
    expect(object.description).toBe('Sample simple transformation');
    expect(object.version).toBe('active');
    expect(object.transformationType).toBe('SimpleTransformation');
    expect(object.isGenerated).toBe(false);
    expect(object.sourceUri).toBe('source/main');
    expect(object.fixPointArithmetic).toBe(false);
    expect(object.activeUnicodeCheck).toBe(true);
    expect(object.packageRef?.name).toBe('$TMP');
    expect(object.link).toHaveLength(3);
    expect(object.link?.[0]).toMatchObject({
      href: 'source/main',
      rel: 'http://www.sap.com/adt/relations/source',
      type: 'text/plain',
    });
    expect(object.syntaxConfiguration?.language?.description).toBe(
      'Standard ABAP',
    );
  }

  override validateBuilt(xml: string): void {
    expect(xml).toContain(
      'xmlns:trans="http://www.sap.com/adt/transformation"',
    );
    expect(xml).toContain('<trans:transformation');
    expect(xml).toContain('adtcore:name="ZXSLT_SAMPLE"');
    expect(xml).toContain('trans:transformationType="SimpleTransformation"');
    expect(xml).toContain('trans:isGenerated="false"');
    expect(xml).toContain('abapsource:sourceUri="source/main"');
  }
}

describe('TransformationScenario', () => {
  const scenario = new TransformationScenario();
  for (const fixture of scenario.fixtures) {
    it(fixture.path.replace('.xml', ''), async () => {
      await checkScenarioFixture(scenario, fixture);
    });
  }
});
