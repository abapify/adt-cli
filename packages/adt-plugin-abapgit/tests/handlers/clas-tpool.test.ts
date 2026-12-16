import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classHandler } from '../../src/lib/handlers/objects/clas.ts';
import {
  buildClasTpoolItems,
  parseExistingClasTpool,
} from '../../src/lib/handlers/objects/tpool.ts';
import type { ClasTpoolItem } from '../../src/lib/handlers/objects/tpool.ts';

const MAIN_SOURCE = 'CLASS zcl_demo_text DEFINITION PUBLIC.\nENDCLASS.\n';
const DEFINITIONS_SOURCE =
  'CLASS zcl_demo_text DEFINITION PUBLIC.\nENDCLASS.\n';

function classObject(
  data: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    name: 'ZCL_DEMO_TEXT',
    kind: 'Class',
    dataSync: {
      name: 'ZCL_DEMO_TEXT',
      language: 'EN',
      description: 'Demo class',
      include: [{ includeType: 'main' }],
      ...data,
    },
    getIncludeSource: async () => MAIN_SOURCE,
  };
}

function serializeExplicit(
  object: unknown,
  options: Record<string, unknown> & { sources: Record<string, string> },
) {
  return classHandler.serialize(object as never, options as never);
}

function xmlContent(files: { path: string; content: string }[]): string {
  const file = files.find((candidate) => candidate.path.endsWith('.clas.xml'));
  assert.ok(file, 'expected a .clas.xml file');
  return file.content;
}

function clasValuesFromXml(xml: string): Record<string, unknown> {
  const parsed = classHandler.schema.parse(xml) as {
    abapGit?: { abap?: { values?: Record<string, unknown> } };
  };
  assert.ok(parsed.abapGit?.abap?.values, 'expected abapGit values');
  return parsed.abapGit.abap.values;
}

function tpoolItemsFromXml(xml: string): ClasTpoolItem[] {
  const values = clasValuesFromXml(xml) as {
    TPOOL?: { item?: ClasTpoolItem | ClasTpoolItem[] };
  };
  const raw = values.TPOOL?.item ?? [];
  return Array.isArray(raw) ? raw : [raw];
}

const PRESERVED_CLAS_XML = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS" serializer_version="v1.0.0">',
  '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
  '<asx:values>',
  '<VSEOCLASS><CLSNAME>ZCL_DEMO_TEXT</CLSNAME><LANGU>E</LANGU></VSEOCLASS>',
  '<TPOOL>',
  '<item><ID>I</ID><KEY>001</KEY><ENTRY>Old symbol</ENTRY><LENGTH>10</LENGTH></item>',
  '<item><ID>R</ID><ENTRY>Not a class title</ENTRY><LENGTH>17</LENGTH></item>',
  '</TPOOL>',
  '</asx:values>',
  '</asx:abap>',
  '</abapGit>',
  '',
].join('\n');

describe('clas legacy TPOOL serialization', () => {
  it('builds ID=I text symbols only, without a report title', () => {
    const items = buildClasTpoolItems({
      sources: { symbols: '002=Second\r\n@MaxLength:12\r\n001=Demo symbol' },
      preservedItems: [
        { ID: 'R', ENTRY: 'Stale title', LENGTH: '11' },
        { ID: 'I', KEY: '009', ENTRY: 'Stale', LENGTH: '5' },
      ],
    });
    assert.deepEqual(items, [
      { ID: 'I', KEY: '001', ENTRY: 'Demo symbol', LENGTH: '12' },
      { ID: 'I', KEY: '002', ENTRY: 'Second', LENGTH: '6' },
    ]);
  });

  it('preserves existing ID=I items while symbols is unselected and clears them on empty symbols', () => {
    const preservedItems = parseExistingClasTpool(PRESERVED_CLAS_XML);
    assert.deepEqual(buildClasTpoolItems({ sources: {}, preservedItems }), [
      { ID: 'I', KEY: '001', ENTRY: 'Old symbol', LENGTH: '10' },
    ]);
    assert.deepEqual(
      buildClasTpoolItems({ sources: { symbols: '' }, preservedItems }),
      [],
    );
  });

  it('parses existing clas TPOOL items whitespace-exactly', () => {
    const items = parseExistingClasTpool(PRESERVED_CLAS_XML);
    assert.deepEqual(items, [
      { ID: 'I', KEY: '001', ENTRY: 'Old symbol', LENGTH: '10' },
      { ID: 'R', ENTRY: 'Not a class title', LENGTH: '17' },
    ]);
  });

  it('fails closed when the preserved clas XML is malformed', () => {
    assert.throws(
      () => parseExistingClasTpool('<abapGit version="v1.0.0"'),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_MATERIALIZATION_UNSUPPORTED',
    );
  });

  it('serializes explicit main, definitions and symbols into abap files plus a TPOOL clas.xml', async () => {
    const files = await serializeExplicit(classObject(), {
      sources: {
        main: MAIN_SOURCE,
        definitions: DEFINITIONS_SOURCE,
        symbols: '@MaxLength:12\r\n001=Demo symbol',
      },
    });
    assert.deepEqual(files.map((file) => file.path).sort(), [
      'zcl_demo_text.clas.abap',
      'zcl_demo_text.clas.locals_def.abap',
      'zcl_demo_text.clas.xml',
    ]);
    assert.equal(
      files.find((file) => file.path.endsWith('.clas.abap'))?.content,
      MAIN_SOURCE,
    );
    assert.equal(
      files.find((file) => file.path.endsWith('.locals_def.abap'))?.content,
      DEFINITIONS_SOURCE,
    );
    const values = clasValuesFromXml(xmlContent(files));
    assert.deepEqual(values['VSEOCLASS'], {
      CLSNAME: 'ZCL_DEMO_TEXT',
      LANGU: 'E',
      DESCRIPT: 'Demo class',
      STATE: '1',
      CLSCCINCL: 'X',
      UNICODE: 'X',
    });
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), [
      { ID: 'I', KEY: '001', ENTRY: 'Demo symbol', LENGTH: '12' },
    ]);
  });

  it('does not emit .clas.abap when main is not selected', async () => {
    const files = await serializeExplicit(classObject(), {
      sources: { symbols: '001=Symbol' },
    });
    assert.deepEqual(
      files.map((file) => file.path),
      ['zcl_demo_text.clas.xml'],
    );
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), [
      { ID: 'I', KEY: '001', ENTRY: 'Symbol', LENGTH: '6' },
    ]);
  });

  it('keeps whitespace-padded ENTRY values byte-exact in the XML', async () => {
    const files = await serializeExplicit(classObject(), {
      sources: { symbols: '001=  padded  ' },
    });
    const xml = xmlContent(files);
    assert.ok(xml.includes('<ENTRY>  padded  </ENTRY>'));
    assert.deepEqual(parseExistingClasTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '  padded  ', LENGTH: '10' },
    ]);
  });

  it('preserves unselected text symbols from the existing clas.xml', async () => {
    const files = await serializeExplicit(classObject(), {
      sources: { main: MAIN_SOURCE },
      preservedClasXml: PRESERVED_CLAS_XML,
    });
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), [
      { ID: 'I', KEY: '001', ENTRY: 'Old symbol', LENGTH: '10' },
    ]);
  });

  it('clears preserved text symbols when symbols is explicitly empty', async () => {
    const files = await serializeExplicit(classObject(), {
      sources: { main: MAIN_SOURCE, symbols: '' },
      preservedClasXml: PRESERVED_CLAS_XML,
    });
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), []);
    assert.ok(!xmlContent(files).includes('<TPOOL>'));
  });

  it('rejects unknown source component keys', async () => {
    await assert.rejects(
      serializeExplicit(classObject(), { sources: { snippets: 'x' } }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    );
  });

  it('rejects text-pool components in AFF mode instead of guessing legacy TPOOL', async () => {
    await assert.rejects(
      serializeExplicit(classObject(), {
        sources: { symbols: '001=Symbol' },
        format: 'aff',
      } as Record<string, unknown> & { sources: Record<string, string> }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    );
  });

  it('keeps mutable-mode serialization without TPOOL', async () => {
    const files = await classHandler.serialize(classObject() as never);
    assert.deepEqual(files.map((file) => file.path).sort(), [
      'zcl_demo_text.clas.abap',
      'zcl_demo_text.clas.xml',
    ]);
    assert.equal(
      files.find((file) => file.path.endsWith('.clas.abap'))?.content,
      MAIN_SOURCE,
    );
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), []);
  });

  it('escapes carriage returns in preserved ENTRY values as &#13;', async () => {
    const preserved = PRESERVED_CLAS_XML.replace(
      '<ENTRY>Old symbol</ENTRY><LENGTH>10</LENGTH>',
      '<ENTRY>A&#13;B</ENTRY><LENGTH>3</LENGTH>',
    );
    assert.equal(parseExistingClasTpool(preserved)[0]?.ENTRY, 'A\rB');
    const files = await serializeExplicit(classObject(), {
      sources: { main: MAIN_SOURCE },
      preservedClasXml: preserved,
    });
    const xml = xmlContent(files);
    assert.ok(xml.includes('<ENTRY>A&#13;B</ENTRY>'));
    assert.equal(parseExistingClasTpool(xml)[0]?.ENTRY, 'A\rB');
  });

  it('rejects preserved TPOOL items without a required ID element', () => {
    const xml = PRESERVED_CLAS_XML.replace('<ID>I</ID>', '');
    assert.throws(
      () => parseExistingClasTpool(xml),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_MATERIALIZATION_UNSUPPORTED' &&
        error.message.includes('without a required <ID>'),
    );
  });

  it('does not parse preserved clas xml when symbols is explicitly provided', async () => {
    const malformed = '<abapGit version="v1.0.0"';
    const cleared = await serializeExplicit(classObject(), {
      sources: { main: MAIN_SOURCE, symbols: '' },
      preservedClasXml: malformed,
    });
    assert.ok(!xmlContent(cleared).includes('<TPOOL>'));
    const replaced = await serializeExplicit(classObject(), {
      sources: { main: MAIN_SOURCE, symbols: '001=New symbol' },
      preservedClasXml: malformed,
    });
    assert.deepEqual(tpoolItemsFromXml(xmlContent(replaced)), [
      { ID: 'I', KEY: '001', ENTRY: 'New symbol', LENGTH: '10' },
    ]);
  });

  it('still fails closed on malformed preserved clas xml while symbols is unselected', async () => {
    await assert.rejects(
      serializeExplicit(classObject(), {
        sources: { main: MAIN_SOURCE },
        preservedClasXml: '<abapGit version="v1.0.0"',
      }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_MATERIALIZATION_UNSUPPORTED',
    );
  });
});
