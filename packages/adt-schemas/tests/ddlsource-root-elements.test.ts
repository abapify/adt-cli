import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { ddlSource } from '../src/schemas/index';

/**
 * Some SAP releases answer the DDLS metadata GET with a `<ddl:source>` root
 * element instead of the classic `<ddl:ddlSource>` root. Both carry the same
 * `DdlSource` content, so the schema declares both root elements.
 */
const SOURCE_ROOTED_XML = `<?xml version="1.0" encoding="UTF-8" ?>
<ddl:source
  xmlns:ddl="http://www.sap.com/adt/ddl"
  xmlns:abapsource="http://www.sap.com/adt/abapsource"
  xmlns:adtcore="http://www.sap.com/adt/core"
  xmlns:atom="http://www.w3.org/2005/Atom"
  abapsource:sourceUri="/sap/bc/adt/ddic/ddl/sources/z_demo_ddls/source/main"
  adtcore:name="Z_DEMO_DDLS"
  adtcore:type="DDLS/DF"
  adtcore:description="Demo CDS view"
  adtcore:masterLanguage="EN"
  adtcore:responsible="DEMO"
  adtcore:abapLanguageVersion="0"
  ddl:source_origin="abapDevelopmentTools"
  ddl:source_type="viewEntity">
  <atom:link
    href="./z_demo_ddls/source/main"
    rel="http://www.sap.com/adt/relations/source"
    type="text/plain" />
</ddl:source>
`;

const DDL_SOURCE_ROOTED_BUILD_INPUT = {
  source: {
    name: 'Z_DEMO_DDLS',
    type: 'DDLS/DF',
    description: 'Demo CDS view',
    masterLanguage: 'EN',
    source_origin: 'abapDevelopmentTools',
    source_type: 'viewEntity',
  },
} as const;

const DDL_SOURCE_CLASSIC_BUILD_INPUT = {
  ddlSource: {
    name: 'Z_DEMO_DDLS',
    type: 'DDLS/DF',
    description: 'Demo CDS view',
    masterLanguage: 'EN',
    source_origin: 'abapDevelopmentTools',
    source_type: 'viewEntity',
  },
} as const;

describe('ddlSource schema accepts both SAP metadata root elements', () => {
  it('parses the classic <ddl:ddlSource> root', async () => {
    const xml = await fixtures.ddic.ddl.source.load();
    const parsed = ddlSource.parse(xml);

    expect('ddlSource' in parsed).toBe(true);
    const classic = parsed as { ddlSource?: Record<string, unknown> };
    expect(classic.ddlSource).toBeDefined();
    expect(classic.ddlSource?.['name']).toBe('Z_AFF_DDLS');
    expect(classic.ddlSource?.['source_origin']).toBe('abapDevelopmentTools');
    expect(classic.ddlSource?.['source_type']).toBe('viewEntity');
  });

  it('parses the alternate <ddl:source> root with the same content shape', () => {
    const parsed = ddlSource.parse(SOURCE_ROOTED_XML);

    expect('source' in parsed).toBe(true);
    const alternate = parsed as { source?: Record<string, unknown> };
    expect(alternate.source).toBeDefined();
    expect(alternate.source?.['name']).toBe('Z_DEMO_DDLS');
    expect(alternate.source?.['description']).toBe('Demo CDS view');
    expect(alternate.source?.['masterLanguage']).toBe('EN');
    expect(alternate.source?.['source_origin']).toBe('abapDevelopmentTools');
    expect(alternate.source?.['source_type']).toBe('viewEntity');
    expect(alternate.source?.['sourceUri']).toBe(
      '/sap/bc/adt/ddic/ddl/sources/z_demo_ddls/source/main',
    );
  });

  it('builds each root spelling from its wrapped data key', () => {
    const alternateBuilt = ddlSource.build(DDL_SOURCE_ROOTED_BUILD_INPUT);
    expect(alternateBuilt).toContain('<ddl:source');
    expect(alternateBuilt).toContain('adtcore:name="Z_DEMO_DDLS"');

    const classicBuilt = ddlSource.build(DDL_SOURCE_CLASSIC_BUILD_INPUT);
    expect(classicBuilt).toContain('<ddl:ddlSource');
    expect(classicBuilt).toContain('adtcore:name="Z_DEMO_DDLS"');
  });
});
