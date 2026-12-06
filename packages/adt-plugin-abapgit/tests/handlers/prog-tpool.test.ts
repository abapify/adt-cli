import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AdkInclude } from '../../src/lib/handlers/adk.ts';
import { programHandler } from '../../src/lib/handlers/objects/prog.ts';
import {
  buildProgTpoolItems,
  parseExistingProgTpool,
  textSymbolItems,
  selectionTextItems,
  headingTextItems,
} from '../../src/lib/handlers/objects/tpool.ts';
import type { ProgTpoolItem } from '../../src/lib/handlers/objects/tpool.ts';

function programObject(
  data: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    name: 'ZPROG_SAMPLE',
    kind: 'Program',
    isLoaded: true,
    dataSync: {
      name: 'ZPROG_SAMPLE',
      programType: 'executableProgram',
      ...data,
    },
  };
}

function serializeExplicit(
  object: unknown,
  sources: Record<string, string>,
  preservedProgXml?: string,
) {
  return programHandler.serialize(
    object as never,
    {
      sources,
      ...(preservedProgXml !== undefined ? { preservedProgXml } : {}),
    } as never,
  );
}

function xmlContent(files: { path: string; content: string }[]): string {
  const file = files.find((candidate) => candidate.path.endsWith('.prog.xml'));
  assert.ok(file, 'expected a .prog.xml file');
  return file.content;
}

function abapContent(
  files: { path: string; content: string }[],
): string | undefined {
  return files.find((candidate) => candidate.path.endsWith('.prog.abap'))
    ?.content;
}

/** Extract parsed TPOOL items from a serialized .prog.xml payload. */
function tpoolItemsFromXml(xml: string): ProgTpoolItem[] {
  const values = programValuesFromXml(xml) as {
    TPOOL?: { item?: ProgTpoolItem | ProgTpoolItem[] };
  };
  const raw = values.TPOOL?.item ?? [];
  return Array.isArray(raw) ? raw : [raw];
}

function programValuesFromXml(xml: string): unknown {
  const parsed = programHandler.schema.parse(xml) as {
    abapGit?: { abap?: { values?: unknown } };
  };
  assert.ok(parsed.abapGit?.abap?.values, 'expected abapGit values');
  return parsed.abapGit.abap.values;
}

describe('prog legacy TPOOL serialization', () => {
  it('emits the report title from the program description', () => {
    const items = buildProgTpoolItems({
      description: 'Sample report',
      sources: {},
      preservedItems: [],
    });
    assert.deepEqual(items, [
      { ID: 'R', ENTRY: 'Sample report', LENGTH: '13' },
    ]);
  });

  it('omits the report title while the description is empty', () => {
    const items = buildProgTpoolItems({
      description: '',
      sources: {},
      preservedItems: [],
    });
    assert.deepEqual(items, []);
  });

  it('parses text symbols with @MaxLength and equals signs inside text', () => {
    const items = textSymbolItems(
      '# comment\r\n@MaxLength:20\r\n001=Hello, sanitized world!\r\n\r\n002=A=B=C',
    );
    assert.deepEqual(items, [
      { ID: 'I', KEY: '001', ENTRY: 'Hello, sanitized world!', LENGTH: '20' },
      { ID: 'I', KEY: '002', ENTRY: 'A=B=C', LENGTH: '5' },
    ]);
  });

  it('parses maintained, DDIC-referenced and unmaintained selection texts', () => {
    const items = selectionTextItems(
      [
        'P_CARRID =?Carrier placeholder',
        '@DDICReference',
        'P_DATE=.',
        'P_FLAG=Custom flag',
      ].join('\r\n'),
    );
    assert.deepEqual(items, [
      { ID: 'S', KEY: 'P_DATE', ENTRY: '.', LENGTH: '9', SPLIT: 'D' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Custom flag', LENGTH: '19' },
    ]);
  });

  it('parses list and column headers with zero-padded keys', () => {
    const items = headingTextItems(
      'listHeader=Sample report header\r\n\r\ncolumnHeader_1=One\r\ncolumnHeader_4=Four\r\ncolumnHeader_9=Ignored',
    );
    assert.deepEqual(items, [
      { ID: 'T', ENTRY: 'Sample report header', LENGTH: '20' },
      { ID: 'H', KEY: '001', ENTRY: 'One', LENGTH: '3' },
      { ID: 'H', KEY: '004', ENTRY: 'Four', LENGTH: '4' },
    ]);
  });

  it('sorts items deterministically by id and key', () => {
    const items = buildProgTpoolItems({
      description: 'Title',
      sources: {
        symbols: '002=Second\r\n001=First',
        selections: 'P_B=B\r\nP_A=A',
        headings: 'listHeader=Header\r\ncolumnHeader_1=One',
      },
      preservedItems: [],
    });
    assert.deepEqual(
      items.map((item) => [item.ID, item.KEY ?? '']),
      [
        ['H', '001'],
        ['I', '001'],
        ['I', '002'],
        ['R', ''],
        ['S', 'P_A'],
        ['S', 'P_B'],
        ['T', ''],
      ],
    );
  });

  it('serializes explicit sources into .prog.abap and a TPOOL .prog.xml', async () => {
    const files = await serializeExplicit(
      programObject({ description: 'Demo' }),
      {
        main: 'REPORT zprog_sample.',
        symbols: '@MaxLength:9\r\n001=Symbol',
        selections: 'P_FLAG=Flag',
        headings: 'listHeader=Header',
      },
    );
    assert.deepEqual(files.map((file) => file.path).sort(), [
      'zprog_sample.prog.abap',
      'zprog_sample.prog.xml',
    ]);
    assert.equal(abapContent(files), 'REPORT zprog_sample.');
    const parsed = programValuesFromXml(xmlContent(files)) as {
      PROGDIR?: { NAME?: string; SUBC?: string };
    };
    assert.equal(parsed.PROGDIR?.NAME, 'ZPROG_SAMPLE');
    assert.equal(parsed.PROGDIR?.SUBC, '1');
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), [
      { ID: 'I', KEY: '001', ENTRY: 'Symbol', LENGTH: '9' },
      { ID: 'R', ENTRY: 'Demo', LENGTH: '4' },
      { ID: 'S', KEY: 'P_FLAG', ENTRY: 'Flag', LENGTH: '12' },
      { ID: 'T', ENTRY: 'Header', LENGTH: '6' },
    ]);
  });

  it('keeps KEY and SPLIT fields through an XML round-trip', async () => {
    const files = await serializeExplicit(programObject(), {
      selections: '@DDICReference\r\nP_CARRID=ignored',
    });
    const items = tpoolItemsFromXml(xmlContent(files));
    assert.deepEqual(items, [
      { ID: 'S', KEY: 'P_CARRID', ENTRY: '.', LENGTH: '9', SPLIT: 'D' },
    ]);
  });

  it('does not emit .prog.abap when main is not selected', async () => {
    const files = await serializeExplicit(programObject(), {
      symbols: '001=Symbol',
    });
    assert.deepEqual(
      files.map((file) => file.path),
      ['zprog_sample.prog.xml'],
    );
    assert.equal(tpoolItemsFromXml(xmlContent(files)).length, 1);
  });

  it('preserves unselected TPOOL categories from the existing .prog.xml', async () => {
    const existingXml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG" serializer_version="v1.0.0">',
      '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
      '<asx:values>',
      '<PROGDIR><NAME>ZPROG_SAMPLE</NAME><SUBC>1</SUBC></PROGDIR>',
      '<TPOOL>',
      '<item><ID>R</ID><ENTRY>Old title</ENTRY><LENGTH>9</LENGTH></item>',
      '<item><ID>I</ID><KEY>001</KEY><ENTRY>Old symbol</ENTRY><LENGTH>10</LENGTH></item>',
      '<item><ID>S</ID><KEY>P_KEEP</KEY><ENTRY>Keep me</ENTRY><LENGTH>15</LENGTH></item>',
      '<item><ID>T</ID><ENTRY>Old header</ENTRY><LENGTH>10</LENGTH></item>',
      '</TPOOL>',
      '</asx:values>',
      '</asx:abap>',
      '</abapGit>',
      '',
    ].join('\n');
    const files = await serializeExplicit(
      programObject({ description: 'New title' }),
      { selections: 'P_NEW=Fresh', symbols: '' },
      existingXml,
    );
    // `symbols` is explicitly provided (empty) -> cleared; `selections` is
    // provided -> replaced; the `I` items ride the symbols category (cleared)
    // while the unselected `headings` category is preserved.
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), [
      { ID: 'R', ENTRY: 'New title', LENGTH: '9' },
      { ID: 'S', KEY: 'P_NEW', ENTRY: 'Fresh', LENGTH: '13' },
      { ID: 'T', ENTRY: 'Old header', LENGTH: '10' },
    ]);
  });

  it('binds @MaxLength strictly to the immediately following entry', () => {
    const items = textSymbolItems(
      '@MaxLength:20\r\n\r\n001=After blank\r\n@MaxLength:30\r\n# note\r\n002=After comment\r\n@MaxLength:40\r\n@Other\r\n003=After annotation',
    );
    assert.deepEqual(items, [
      { ID: 'I', KEY: '001', ENTRY: 'After blank', LENGTH: '11' },
      { ID: 'I', KEY: '002', ENTRY: 'After comment', LENGTH: '13' },
      { ID: 'I', KEY: '003', ENTRY: 'After annotation', LENGTH: '16' },
    ]);
  });

  it('binds @DDICReference strictly to the immediately following entry', () => {
    const items = selectionTextItems(
      '@DDICReference\r\n\r\nP_A=Custom A\r\n@DDICReference\r\n@Other\r\nP_B=Custom B',
    );
    assert.deepEqual(items, [
      { ID: 'S', KEY: 'P_A', ENTRY: 'Custom A', LENGTH: '16' },
      { ID: 'S', KEY: 'P_B', ENTRY: 'Custom B', LENGTH: '16' },
    ]);
  });

  it('fails closed when the preserved metadata XML is malformed', async () => {
    await assert.rejects(
      serializeExplicit(
        programObject({ description: 'Demo' }),
        {
          selections: 'P_NEW=Fresh',
        },
        '<abapGit version="v1.0.0"',
      ),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_MATERIALIZATION_UNSUPPORTED',
    );
  });

  it('keeps whitespace-padded ENTRY values byte-exact in the XML', async () => {
    const files = await serializeExplicit(programObject(), {
      symbols: '001=  padded  ',
    });
    const xml = xmlContent(files);
    assert.ok(xml.includes('<ENTRY>  padded  </ENTRY>'));
    // The preservation reader must recover the padded value byte-exactly;
    // the stock schema parser normalizes text nodes and trims it.
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '  padded  ', LENGTH: '10' },
    ]);
  });

  it('emits multi-line indented .prog.xml with exact padded and escaped ENTRY values', async () => {
    const files = await serializeExplicit(programObject(), {
      symbols: '001=  padded & <text>  \r\n002=   \r\n003=Cost $$ and $& end',
    });
    const xml = xmlContent(files);
    // Pretty indentation identical to the other abapGit handlers.
    assert.ok(xml.includes('\n      <PROGDIR>\n'));
    assert.ok(xml.includes('\n      <TPOOL>\n'));
    // Padded, entity-bearing, and whitespace-only entries stay byte-exact.
    assert.ok(xml.includes('<ENTRY>  padded &amp; &lt;text&gt;  </ENTRY>'));
    assert.ok(xml.includes('<ENTRY>   </ENTRY>'));
    // JS replacement patterns ($$, $&) stay literal text in the XML.
    assert.ok(xml.includes('<ENTRY>Cost $$ and $&amp; end</ENTRY>'));
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '  padded & <text>  ', LENGTH: '19' },
      { ID: 'I', KEY: '002', ENTRY: '   ', LENGTH: '3' },
      { ID: 'I', KEY: '003', ENTRY: 'Cost $$ and $& end', LENGTH: '18' },
    ]);
  });

  it('treats a valid document without TPOOL as having nothing to preserve', () => {
    const xml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG" serializer_version="v1.0.0">',
      '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
      '<asx:values>',
      '<PROGDIR><NAME>ZPROG_SAMPLE</NAME><SUBC>1</SUBC></PROGDIR>',
      '</asx:values>',
      '</asx:abap>',
      '</abapGit>',
      '',
    ].join('\n');
    assert.deepEqual(parseExistingProgTpool(xml), []);
  });

  it('rejects unknown source component keys', async () => {
    await assert.rejects(
      serializeExplicit(programObject(), { snippets: 'x' }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    );
  });

  it('rejects text-pool components for includes', async () => {
    const include = {
      name: 'ZPROG_SAMPLE_INC',
      kind: AdkInclude.kind,
      dataSync: { name: 'ZPROG_SAMPLE_INC' },
    };
    await assert.rejects(
      serializeExplicit(include, { symbols: '001=Symbol' }),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    );
  });

  it('serializes an include with main only and no TPOOL', async () => {
    const files = await serializeExplicit(
      { name: 'ZPROG_SAMPLE_INC', kind: AdkInclude.kind },
      { main: 'INCLUDE zprog_sample_inc.' },
    );
    assert.deepEqual(files.map((file) => file.path).sort(), [
      'zprog_sample_inc.prog.abap',
      'zprog_sample_inc.prog.xml',
    ]);
    const parsed = programValuesFromXml(xmlContent(files)) as {
      PROGDIR?: { SUBC?: string };
    };
    assert.equal(parsed.PROGDIR?.SUBC, 'I');
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), []);
  });

  it('keeps mutable-mode serialization without TPOOL', async () => {
    const files = await programHandler.serialize({
      name: 'ZPROG_SAMPLE',
      kind: 'Program',
      isLoaded: true,
      dataSync: { description: 'Mutable title' },
      getSource: async () => 'REPORT zprog_sample.',
    } as never);
    assert.deepEqual(files.map((file) => file.path).sort(), [
      'zprog_sample.prog.abap',
      'zprog_sample.prog.xml',
    ]);
    assert.deepEqual(tpoolItemsFromXml(xmlContent(files)), []);
  });
});

describe('prog legacy TPOOL XML parsing tolerance', () => {
  /** Full owned `.prog.xml` document with the given raw `<item>` markup. */
  function preservedProgXml(items: string[]): string {
    return [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG" serializer_version="v1.0.0">',
      '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
      '<asx:values>',
      '<PROGDIR><NAME>ZPROG_SAMPLE</NAME><SUBC>1</SUBC></PROGDIR>',
      `<TPOOL>${items.join('')}</TPOOL>`,
      '</asx:values>',
      '</asx:abap>',
      '</abapGit>',
      '',
    ].join('\n');
  }

  function item(id: string, rawEntry: string): string {
    return (
      `<item><ID>${id}</ID><KEY>001</KEY>` +
      `<ENTRY>${rawEntry}</ENTRY><LENGTH>1</LENGTH></item>`
    );
  }

  it('decodes character references in one pass without double-decoding', () => {
    const xml = preservedProgXml([
      item('I', '&#x26;#65;'),
      item('I', '&#x26;lt;'),
      item('I', '&amp;#65;'),
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '&#65;', LENGTH: '1' },
      { ID: 'I', KEY: '001', ENTRY: '&lt;', LENGTH: '1' },
      { ID: 'I', KEY: '001', ENTRY: '&#65;', LENGTH: '1' },
    ]);
  });

  it('keeps out-of-range numeric character references verbatim instead of throwing', () => {
    const xml = preservedProgXml([
      item('I', '&#x110000;'),
      item('I', '&#1114112;'),
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '&#x110000;', LENGTH: '1' },
      { ID: 'I', KEY: '001', ENTRY: '&#1114112;', LENGTH: '1' },
    ]);
  });

  it('extracts items from whitespace-tolerant and self-closing TPOOL spellings', () => {
    const xml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG" serializer_version="v1.0.0">',
      '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
      '<asx:values>',
      '<PROGDIR><NAME>ZPROG_SAMPLE</NAME><SUBC>1</SUBC></PROGDIR>',
      '<TPOOL >',
      '<item ><ID >I</ID ><KEY >001</KEY ><ENTRY >  spaced  </ENTRY ><LENGTH >10</LENGTH ></item >',
      '<item kind="text" ><ID >S</ID ><KEY >002</KEY ><ENTRY /><LENGTH >0</LENGTH ></item >',
      '</TPOOL >',
      '</asx:values>',
      '</asx:abap>',
      '</abapGit>',
      '',
    ].join('\n');
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '  spaced  ', LENGTH: '10' },
      { ID: 'S', KEY: '002', ENTRY: '', LENGTH: '0' },
    ]);
  });

  it('reads tags whose quoted attribute values contain markup characters', () => {
    const xml = preservedProgXml([
      '<item attr="a>b" note="it\'s / ok">' +
        '<ID>I</ID><KEY>001</KEY><ENTRY>One</ENTRY><LENGTH>3</LENGTH></item>',
      '<item><ID>S</ID><KEY>002</KEY><ENTRY attr="x>y"/></item>',
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: 'One', LENGTH: '3' },
      { ID: 'S', KEY: '002', ENTRY: '' },
    ]);
  });

  it('ignores commented-out items inside the TPOOL span', () => {
    const xml = preservedProgXml([
      '<!-- <item><ID>I</ID><KEY>999</KEY><ENTRY>Ghost</ENTRY><LENGTH>5</LENGTH></item> -->',
      '<item><ID>I</ID><KEY>001</KEY><ENTRY>Real</ENTRY><LENGTH>4</LENGTH></item>',
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: 'Real', LENGTH: '4' },
    ]);
  });

  it('keeps CDATA section bytes verbatim while decoding surrounding text', () => {
    const xml = preservedProgXml([
      '<item><ID>I</ID><KEY>001</KEY>' +
        '<ENTRY><![CDATA[  raw & <text> &#x26;#65;  ]]></ENTRY>' +
        '<LENGTH>1</LENGTH></item>',
      '<item><ID>I</ID><KEY>002</KEY>' +
        '<ENTRY>a&amp;b<![CDATA[c & d]]>e&lt;f</ENTRY>' +
        '<LENGTH>1</LENGTH></item>',
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      {
        ID: 'I',
        KEY: '001',
        ENTRY: '  raw & <text> &#x26;#65;  ',
        LENGTH: '1',
      },
      { ID: 'I', KEY: '002', ENTRY: 'a&bc & de<f', LENGTH: '1' },
    ]);
  });

  it('keeps NUL and lone surrogate character references verbatim', () => {
    const xml = preservedProgXml([
      item('I', '&#0;'),
      item('I', '&#xd800;'),
      item('I', '&#55296;'),
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '&#0;', LENGTH: '1' },
      { ID: 'I', KEY: '001', ENTRY: '&#xd800;', LENGTH: '1' },
      { ID: 'I', KEY: '001', ENTRY: '&#55296;', LENGTH: '1' },
    ]);
  });

  it('keeps XML-forbidden character references verbatim and decodes allowed ones', () => {
    const xml = preservedProgXml([
      item('I', '&#x1;'),
      item('I', '&#xFFFE;'),
      item('I', '&#xFFFF;'),
      item('I', 'A&#x9;B&#x20;C&#x10FFFF;D&#x10000;E'),
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: '&#x1;', LENGTH: '1' },
      { ID: 'I', KEY: '001', ENTRY: '&#xFFFE;', LENGTH: '1' },
      { ID: 'I', KEY: '001', ENTRY: '&#xFFFF;', LENGTH: '1' },
      {
        ID: 'I',
        KEY: '001',
        ENTRY: 'A\tB C\u{10FFFF}D\u{10000}E',
        LENGTH: '1',
      },
    ]);
  });

  it('skips processing instructions and DOCTYPE declarations while scanning', () => {
    const xml = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<!DOCTYPE abapGit>',
      '<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG" serializer_version="v1.0.0">',
      '<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">',
      '<asx:values>',
      '<PROGDIR><NAME>ZPROG_SAMPLE</NAME><SUBC>1</SUBC></PROGDIR>',
      '<?abap note="not an element"?>',
      '<TPOOL><item><ID>I</ID><KEY>001</KEY><ENTRY>kept</ENTRY><LENGTH>1</LENGTH></item></TPOOL>',
      '</asx:values>',
      '</asx:abap>',
      '</abapGit>',
      '',
    ].join('\n');
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: 'kept', LENGTH: '1' },
    ]);
  });

  it('drops processing instructions inside field content', () => {
    const xml = preservedProgXml([
      '<item><ID>I</ID><KEY>001</KEY>' +
        '<ENTRY>a<?pi x="&lt;y"?>b&amp;c</ENTRY><LENGTH>1</LENGTH></item>',
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: 'ab&c', LENGTH: '1' },
    ]);
  });

  it('keeps scanning through long markup sequences without overflowing the stack', () => {
    const comments = Array.from(
      { length: 20000 },
      (_, index) => `<!-- skip ${index} -->`,
    );
    const xml = preservedProgXml([
      ...comments,
      '<item><ID>I</ID><KEY>001</KEY><ENTRY>Deep</ENTRY><LENGTH>4</LENGTH></item>',
    ]);
    assert.deepEqual(parseExistingProgTpool(xml), [
      { ID: 'I', KEY: '001', ENTRY: 'Deep', LENGTH: '4' },
    ]);
  });

  it('parses large symbol sources with linear accumulation', () => {
    const lines = Array.from({ length: 2000 }, (_, index) => {
      const key = String(index + 1).padStart(4, '0');
      return `${key}=Symbol ${key}`;
    });
    const items = textSymbolItems(lines.join('\r\n'));
    assert.equal(items.length, 2000);
    assert.deepEqual(items[0], {
      ID: 'I',
      KEY: '0001',
      ENTRY: 'Symbol 0001',
      LENGTH: '11',
    });
    assert.deepEqual(items[1999], {
      ID: 'I',
      KEY: '2000',
      ENTRY: 'Symbol 2000',
      LENGTH: '11',
    });
  });
});
