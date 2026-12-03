import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import {
  Scenario,
  checkScenarioFixture,
  type SchemaType,
} from './base/scenario';
import { textelements } from '../../src/schemas/index';

/**
 * Program text elements — GET /sap/bc/adt/textelements/programs/{name}.
 * The fixture is a sanitized faithful shape of the public program evidence:
 * vendor-media source links are present and program versions links are absent.
 */
class TextElementsScenario extends Scenario<typeof textelements> {
  readonly schema = textelements;
  readonly fixtures = [fixtures.textelements.program];

  validateParsed(data: SchemaType<typeof textelements>): void {
    const element = data.textElement;
    expect(element).toMatchObject({
      name: 'ZTEXTPOOL_FIXTURE',
      type: 'PROG/PX',
      language: 'EN',
      masterLanguage: 'EN',
    });
    expect(element.packageRef?.name).toBe('ZTEXTPOOL_PACKAGE');
    const subobjects = element.subobject ?? [];
    expect(subobjects.map((item) => item.name)).toEqual([
      'symbols',
      'selections',
      'headings',
    ]);
    expect(element.link).toEqual([
      expect.objectContaining({
        href: '/sap/bc/adt/vit/wb/object_type/progpx/object_name/ZTEXTPOOL_FIXTURE',
        rel: 'self',
      }),
    ]);
    expect(subobjects.map((subobject) => subobject.link)).toEqual([
      [
        expect.objectContaining({
          href: 'source/symbols',
          rel: 'http://www.sap.com/adt/relations/source',
          type: 'application/vnd.sap.adt.textelements.symbols.v1',
        }),
      ],
      [
        expect.objectContaining({
          href: 'source/selections',
          rel: 'http://www.sap.com/adt/relations/source',
          type: 'application/vnd.sap.adt.textelements.selections.v1',
        }),
      ],
      [
        expect.objectContaining({
          href: 'source/headings',
          rel: 'http://www.sap.com/adt/relations/source',
          type: 'application/vnd.sap.adt.textelements.headings.v1',
        }),
      ],
    ]);
    for (const subobject of subobjects) {
      expect(
        subobject.link?.some(
          (link) => link.rel === 'http://www.sap.com/adt/relations/versions',
        ),
      ).toBe(false);
    }
  }

  override validateBuilt(xml: string): void {
    expect(xml).toContain('xmlns:rept="http://www.sap.com/adt/textelements"');
    expect(xml).toContain('<rept:textElement');
    expect(xml).toContain('type="PROG/PX"');
    expect(xml).toContain('href="source/symbols"');
  }
}

describe('TextElementsScenario', () => {
  const scenario = new TextElementsScenario();
  for (const fixture of scenario.fixtures) {
    it(fixture.path.replace('.xml', ''), async () => {
      await checkScenarioFixture(scenario, fixture);
    });
  }
});
