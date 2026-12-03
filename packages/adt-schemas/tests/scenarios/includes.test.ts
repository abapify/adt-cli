import { describe, it, expect } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import {
  Scenario,
  checkScenarioFixture,
  type SchemaType,
} from './base/scenario';
import { includes } from '../../src/schemas/index';

const VERSIONS_RELATION = 'http://www.sap.com/adt/relations/versions';

/**
 * Test for ABAP include response - GET /sap/bc/adt/programs/includes/{name}
 *
 * Fixture: ZTEST_INCLUDE (sanitized from real SAP response)
 * Source: GET /sap/bc/adt/programs/includes/ztest_include
 */
class IncludesScenario extends Scenario<typeof includes> {
  readonly schema = includes;
  readonly fixtures = [fixtures.programs.include];

  validateParsed(data: SchemaType<typeof includes>): void {
    // parse() returns wrapped format: { elementName: content }
    const abapInclude = (data as { abapInclude?: Record<string, unknown> })
      .abapInclude;
    expect(abapInclude).toBeDefined();

    // Inherited adtcore: attributes
    expect(abapInclude?.name).toBe('ZTEST_INCLUDE');
    expect(abapInclude?.type).toBe('PROG/I');
    expect(abapInclude?.description).toBe('Test Include');
    expect(abapInclude?.responsible).toBe('DEVELOPER');
    expect(abapInclude?.masterLanguage).toBe('EN');
    expect(abapInclude?.version).toBe('active');

    // Inherited abapsource: attributes
    expect(abapInclude?.sourceUri).toBe('source/main');
    expect(abapInclude?.fixPointArithmetic).toBe(true);
    expect(abapInclude?.activeUnicodeCheck).toBe(true);

    // Atom links (source, versions, objectstructure). The generated
    // IncludesSchema type does not declare the link property yet, so the
    // parsed value is read through a structural cast. The runtime parser
    // retains atom:link children of the extended AbapSourceMainObject.
    const links = abapInclude?.link as
      { href?: string; rel?: string; type?: string }[] | undefined;
    expect(links).toBeDefined();
    expect(links).toHaveLength(3);
    const versionsLink = links?.find((link) => link.rel === VERSIONS_RELATION);
    expect(versionsLink).toBeDefined();
    expect(versionsLink?.href).toBe('source/main/versions');
    expect(
      links?.find(
        (link) => link.rel === 'http://www.sap.com/adt/relations/source',
      ),
    ).toMatchObject({ href: 'source/main', type: 'text/plain' });
    expect(
      links?.find(
        (link) =>
          link.rel === 'http://www.sap.com/adt/relations/objectstructure',
      ),
    ).toMatchObject({
      href: 'objectstructure',
      type: 'application/vnd.sap.adt.objectstructure.v2+xml',
    });

    // Package reference
    expect(abapInclude?.packageRef).toMatchObject({
      uri: '/sap/bc/adt/packages/%24tmp',
      type: 'DEVC/K',
      name: '$TMP',
    });

    // Context reference to the owning program
    expect(abapInclude?.contextRef).toMatchObject({
      uri: '/sap/bc/adt/programs/programs/ztest_program',
      type: 'PROG/P',
      name: 'ZTEST_PROGRAM',
    });
  }
}

// Run the scenario
describe('IncludesScenario', () => {
  const scenario = new IncludesScenario();
  for (const fixture of scenario.fixtures) {
    it(fixture.path.replace('.xml', ''), async () => {
      await checkScenarioFixture(scenario, fixture);
    });
  }
});
