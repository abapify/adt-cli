import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { tabletypesContract } from '@abapify/adt-contracts';
import { parseResponse } from '../src/lib/parser';
import { PageRenderer } from '../src/lib/PageRenderer';
import { selectPageResult } from '../src/lib/select-page';
import type { PageResult, ParsedResponse } from '../src/lib/types';
import { matchRoute } from '../src/pages/_routes';
import { tableTypePage } from '../src/pages/sap/bc/adt/ddic/tabletypes/[slug]';

const TABLE_TYPE_URL = '/sap/bc/adt/ddic/tabletypes/zttyp_sample';
const FALLBACK_TITLE = 'TTYP Table Type';

function loadFixture(): string {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/ddic/tabletypes/single.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function pageResultFor(xml = loadFixture()): PageResult {
  const response = parseResponse(xml);
  const result = tableTypePage({ url: TABLE_TYPE_URL, response });
  assert.ok(result, 'table type page did not match its fixture');
  return result;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30));
}

function renderPageResult(result: PageResult): ReactElement {
  return (
    <PageRenderer
      result={result}
      onNavigate={() => undefined}
      onBack={() => undefined}
    />
  );
}

type InkInstance = ReturnType<typeof render>;

function setStdoutRows(instance: InkInstance, rows: number): void {
  Object.defineProperty(instance.stdout, 'rows', {
    value: rows,
    configurable: true,
    writable: true,
  });
}

async function renderFullPage(
  result: PageResult,
  rows: number,
): Promise<{ frame: string; instance: InkInstance }> {
  const instance = render(renderPageResult(result));
  setStdoutRows(instance, rows);
  instance.rerender(renderPageResult(result));
  await tick();
  return {
    frame: stripVTControlCharacters(instance.lastFrame() ?? ''),
    instance,
  };
}

function frameRowCount(frame: string): number {
  const rows = frame.split('\n').length;
  return frame.endsWith('\n') ? rows - 1 : rows;
}

function replaceRequired(
  xml: string,
  search: string,
  replacement: string,
): string {
  const replaced = xml.replace(search, replacement);
  assert.notEqual(replaced, xml, `fixture did not contain ${search}`);
  return replaced;
}

test('TTYP fixture is explicitly synthetic and schema-shaped, not live capture evidence', () => {
  const fixture = loadFixture();
  assert.match(fixture, /Synthetic\/schema-shaped sanitized mock/u);
  assert.match(fixture, /not a live SAP capture/u);
});

test('TTYP fixture parses through the canonical tabletypes contract', () => {
  const parsed = tabletypesContract.bodySchema.parse(loadFixture());
  assert.equal(parsed.tableType.name, 'ZTTYP_SAMPLE');
  assert.equal(parsed.tableType.rowType.typeName, 'ZROW_SAMPLE');
  assert.equal(parsed.tableType.primaryKey.components?.component?.length, 2);
  assert.equal(
    parsed.tableType.secondaryKeys.secondaryKey?.[0]?.components?.component
      ?.length,
    2,
  );
});

test('TTYP renders typed core, scalar, and key metadata from the checked-in fixture', async () => {
  const result = pageResultFor();
  assert.equal(result.title, 'Table Type: ZTTYP_SAMPLE');
  assert.equal(result.subtitle, 'active');
  assert.match(result.footer ?? '', /read-only table type metadata/u);

  const { frame, instance } = await renderFullPage(result, 60);
  for (const needle of [
    'Description: Sample table type',
    'Type: TTYP/TT',
    'Package: $TMP',
    'Responsible: DEVELOPER',
    'Row Type Kind: structure',
    'Row Type Name: ZROW_SAMPLE',
    'Built-in Data Type: CHAR',
    'Built-in Length: 30',
    'Built-in Decimals: 0',
    'Range Type: standard',
    'Initial Row Count: 0',
    'Access Type: standard',
    'Primary Key Definition: KEY_PRIMARY',
    'Primary Key Kind: primary',
    'Primary Key Alias: PRIMARY',
    'Primary Key Visible: yes',
    'Primary Key Editable: no',
    'Primary Components Visible: yes',
    'Secondary Keys Allowed: allowed',
    'Secondary Keys Visible: yes',
    'Secondary Keys Editable: no',
    'Primary Key Components:',
    'Component: KEY_ONE',
    'Component: KEY_TWO',
    'Secondary Keys:',
    'Secondary Key: S1',
    'Access: sorted',
    'Definition: SEC_ONE',
    'Description: First secondary key',
    'Component: FIELD_A',
  ]) {
    assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
  }
  instance.unmount();
});

test('TTYP does not render editor value-help entries as object metadata', async () => {
  const { frame, instance } = await renderFullPage(pageResultFor(), 60);
  assert.equal(frame.includes('Value Help'), false);
  for (const sentinel of [
    'VH_TYPE_KIND_ONLY',
    'VH_KEY_DEFINITION_ONLY',
    'VH_KEY_KIND_ONLY',
    'VH_ACCESS_TYPE_ONLY',
    'VH_SEC_ACCESS_ONLY',
    'VH_SEC_DEFINITION_ONLY',
    'VH_SEC_ALLOWED_ONLY',
  ]) {
    assert.equal(
      frame.includes(sentinel),
      false,
      `${frame} leaked ${sentinel}`,
    );
  }
  instance.unmount();
});

test('TTYP missing or empty optional values do not become misleading rows', async () => {
  const xml = loadFixture()
    .replace('    <ttyp:typeName>ZROW_SAMPLE</ttyp:typeName>\n', '')
    .replace('    <ttyp:rangeType>standard</ttyp:rangeType>\n', '')
    .replace('  <ttyp:initialRowCount>0</ttyp:initialRowCount>\n', '')
    .replace('    <ttyp:alias>PRIMARY</ttyp:alias>\n', '')
    .replace('      ttyp:access="sorted"\n', '')
    .replace('      ttyp:definition="SEC_ONE"\n', '')
    .replace('      ttyp:description="First secondary key"\n', '');
  const { frame, instance } = await renderFullPage(pageResultFor(xml), 60);

  assert.equal(frame.includes('Row Type Name:'), false);
  assert.equal(frame.includes('Range Type:'), false);
  assert.equal(frame.includes('Initial Row Count:'), false);
  assert.equal(frame.includes('Primary Key Alias:'), false);
  assert.equal(frame.includes('Access: sorted'), false);
  assert.equal(frame.includes('Definition: SEC_ONE'), false);
  assert.equal(frame.includes('Description: First secondary key'), false);
  instance.unmount();
});

test('TTYP route selection reaches the typed page', () => {
  const route = matchRoute(TABLE_TYPE_URL);
  assert.ok(route);
  assert.equal(route.pattern, '/sap/bc/adt/ddic/tabletypes/:slug');
  const response = parseResponse(loadFixture());
  assert.equal(
    selectPageResult({ url: TABLE_TYPE_URL, response }).title,
    'Table Type: ZTTYP_SAMPLE',
  );
});

test('TTYP trailing content after the document element falls back generically', () => {
  const response = parseResponse(`${loadFixture()}junk`);
  assert.equal(tableTypePage({ url: TABLE_TYPE_URL, response }), null);
  assert.equal(
    selectPageResult({ url: TABLE_TYPE_URL, response }).title,
    FALLBACK_TITLE,
  );
});

test('TTYP malformed, wrong-root, and missing-name payloads fall back generically', () => {
  const malformedResponse: ParsedResponse = {
    raw: '<ttyp:tableType',
    kind: 'xml',
    data: {},
    links: [],
  };
  assert.equal(
    tableTypePage({ url: TABLE_TYPE_URL, response: malformedResponse }),
    null,
  );
  assert.equal(
    selectPageResult({ url: TABLE_TYPE_URL, response: malformedResponse })
      .title,
    FALLBACK_TITLE,
  );

  for (const xml of [
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>',
    loadFixture().replace(' adtcore:name="ZTTYP_SAMPLE"', ''),
  ]) {
    const response = parseResponse(xml);
    assert.equal(tableTypePage({ url: TABLE_TYPE_URL, response }), null);
    assert.equal(
      selectPageResult({ url: TABLE_TYPE_URL, response }).title,
      FALLBACK_TITLE,
    );
  }
});

const INVALID_BOOLEAN_REPLACEMENTS = [
  [
    '<ttyp:primaryKey ttyp:isVisible="true"',
    '<ttyp:primaryKey ttyp:isVisible="invalid"',
  ],
  [
    'ttyp:isVisible="true" ttyp:isEditable="false">\n    <ttyp:definition>',
    'ttyp:isVisible="true" ttyp:isEditable="invalid">\n    <ttyp:definition>',
  ],
  [
    '<ttyp:components ttyp:isVisible="true">',
    '<ttyp:components ttyp:isVisible="invalid">',
  ],
  [
    '<ttyp:secondaryKeys ttyp:isVisible="true"',
    '<ttyp:secondaryKeys ttyp:isVisible="invalid"',
  ],
  [
    '<ttyp:secondaryKeys ttyp:isVisible="true" ttyp:isEditable="false">',
    '<ttyp:secondaryKeys ttyp:isVisible="true" ttyp:isEditable="invalid">',
  ],
  [
    '<ttyp:components ttyp:isVisible="false">',
    '<ttyp:components ttyp:isVisible="invalid">',
  ],
] as const;

for (const [valid, invalid] of INVALID_BOOLEAN_REPLACEMENTS) {
  test(`TTYP invalid nested boolean at ${valid.slice(0, 45)} falls back generically`, () => {
    const fixture = loadFixture();
    const xml = fixture.replace(valid, invalid);
    assert.notEqual(xml, fixture);
    const response = parseResponse(xml);
    assert.equal(tableTypePage({ url: TABLE_TYPE_URL, response }), null);
    assert.equal(
      selectPageResult({ url: TABLE_TYPE_URL, response }).title,
      FALLBACK_TITLE,
    );
  });
}

test('TTYP invalid nested boolean in a repeated secondary key falls back generically', () => {
  const block = secondaryKeyBlock();
  const invalidBlock = block.replace(
    '<ttyp:components ttyp:isVisible="false">',
    '<ttyp:components ttyp:isVisible="invalid">',
  );
  const xml = loadFixture().replace(block, `${block}\n    ${invalidBlock}`);
  const response = parseResponse(xml);
  assert.equal(tableTypePage({ url: TABLE_TYPE_URL, response }), null);
  assert.equal(
    selectPageResult({ url: TABLE_TYPE_URL, response }).title,
    FALLBACK_TITLE,
  );
});

test('TTYP accepts valid nested xs:boolean attribute lexical one and zero', async () => {
  const replacements = [
    [
      '<ttyp:primaryKey ttyp:isVisible="true" ttyp:isEditable="false">',
      '<ttyp:primaryKey ttyp:isVisible="1" ttyp:isEditable="0">',
    ],
    [
      '<ttyp:components ttyp:isVisible="true">',
      '<ttyp:components ttyp:isVisible="1">',
    ],
    [
      '<ttyp:secondaryKeys ttyp:isVisible="true" ttyp:isEditable="false">',
      '<ttyp:secondaryKeys ttyp:isVisible="1" ttyp:isEditable="0">',
    ],
    [
      '<ttyp:components ttyp:isVisible="false">',
      '<ttyp:components ttyp:isVisible="0">',
    ],
  ] as const;
  const xml = replacements.reduce(
    (current, [valid, replacement]) =>
      replaceRequired(current, valid, replacement),
    loadFixture(),
  );
  const { frame, instance } = await renderFullPage(pageResultFor(xml), 60);
  assert.match(frame, /Primary Key Visible: yes/u);
  assert.match(frame, /Primary Key Editable: no/u);
  assert.match(frame, /Primary Components Visible: yes/u);
  assert.match(frame, /Secondary Keys Visible: yes/u);
  assert.match(frame, /Secondary Keys Editable: no/u);
  assert.match(frame, /Components Visible: no/u);
  instance.unmount();
});

test('TTYP preserves padded valid xs:boolean values', async () => {
  const xml = replaceRequired(
    loadFixture(),
    '<ttyp:primaryKey ttyp:isVisible="true"',
    '<ttyp:primaryKey ttyp:isVisible=" true "',
  );
  const { frame, instance } = await renderFullPage(pageResultFor(xml), 60);
  assert.match(frame, /Primary Key Visible: yes/u);
  instance.unmount();
});

test('TTYP conflicting namespace-local boolean attributes fall back generically', () => {
  const xml = replaceRequired(
    loadFixture(),
    '<ttyp:primaryKey ttyp:isVisible="true"',
    '<ttyp:primaryKey isVisible="invalid" ttyp:isVisible="true"',
  );
  const response = parseResponse(xml);
  assert.equal(tableTypePage({ url: TABLE_TYPE_URL, response }), null);
  assert.equal(
    selectPageResult({ url: TABLE_TYPE_URL, response }).title,
    FALLBACK_TITLE,
  );
});

test('TTYP valid but conflicting namespace-local boolean values fall back generically', () => {
  const xml = replaceRequired(
    loadFixture(),
    '<ttyp:primaryKey ttyp:isVisible="true"',
    '<ttyp:primaryKey isVisible="false" ttyp:isVisible="true"',
  );
  const response = parseResponse(xml);
  assert.equal(tableTypePage({ url: TABLE_TYPE_URL, response }), null);
  assert.equal(
    selectPageResult({ url: TABLE_TYPE_URL, response }).title,
    FALLBACK_TITLE,
  );
});

test('TTYP preserves identifier-only secondary keys', async () => {
  const xml = replaceRequired(
    loadFixture(),
    secondaryKeyBlock(),
    '<ttyp:secondaryKey ttyp:identifier="S9"/>',
  );
  const { frame, instance } = await renderFullPage(pageResultFor(xml), 60);
  assert.match(frame, /Secondary Key: S9/u);
  instance.unmount();
});

test('TTYP exposes package and declared hypermedia navigation without source or write actions', () => {
  const xml = loadFixture().replace(
    '  <adtcore:packageRef',
    '  <atom:link href="/sap/bc/adt/ddic/tabletypes/zttyp_sample/related" rel="http://www.sap.com/adt/relations/related" title="Related Metadata"/>\n  <adtcore:packageRef',
  );
  const result = pageResultFor(xml);
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
  assert.equal(byLabel.get('Object Structure'), undefined);
  assert.equal(
    byLabel.get('Related Metadata'),
    '/sap/bc/adt/ddic/tabletypes/zttyp_sample/related',
  );
  for (const item of result.menu) {
    assert.doesNotMatch(
      item.label,
      /source|write|edit|activate|delete|create|lock/iu,
    );
  }
});

function secondaryKeyBlock(): string {
  const match = loadFixture().match(
    /<ttyp:secondaryKey\s[\s\S]*?<\/ttyp:secondaryKey>/u,
  );
  assert.ok(match, 'fixture lacks a secondary key block');
  return match[0];
}

test('TTYP repeated identical secondary key shapes do not duplicate React keys', async () => {
  const block = secondaryKeyBlock();
  const xml = loadFixture().replace(block, `${block}\n    ${block}`);
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  };
  try {
    const result = pageResultFor(xml);
    const { frame, instance } = await renderFullPage(result, 60);
    const keyRows = frame
      .split('\n')
      .filter((line) => line.includes('Secondary Key: S1'));
    assert.equal(keyRows.length, 2);
    instance.unmount();
  } finally {
    console.error = originalError;
  }
  assert.equal(
    errors.some((entry) => entry.includes('same key')),
    false,
    errors.join('\n'),
  );
});

function schemaValidSecondaryKeysXml(keyCount: number): string {
  const block = secondaryKeyBlock();
  const keys = Array.from({ length: keyCount }, (_, index) =>
    replaceRequired(
      block,
      'ttyp:identifier="S1"',
      `ttyp:identifier="S${String(index + 1).padStart(3, '0')}"`,
    ),
  ).join('\n    ');
  return loadFixture().replace(block, keys);
}

test('TTYP secondary-key collections use the shared adaptive bounded detail window', async () => {
  const result = pageResultFor(schemaValidSecondaryKeysXml(50));
  const { frame, instance } = await renderFullPage(result, 40);

  const windowMatch = /rows 1–(\d+) of (\d+)/u.exec(frame);
  assert.ok(windowMatch, frame);
  const visibleEnd = Number(windowMatch[1]);
  const totalRows = Number(windowMatch[2]);
  assert.ok(visibleEnd > 0, frame);
  assert.ok(totalRows > visibleEnd, frame);
  assert.match(frame, /more rows/u);
  assert.match(frame, /Description: Sample table type/u);
  assert.match(frame, /Access Type: standard/u);
  assert.doesNotMatch(frame, /Secondary Key: S001/u);
  assert.ok(frameRowCount(frame) <= 40, frame);

  instance.stdin.write('n');
  await tick();
  const nextFrame = stripVTControlCharacters(instance.lastFrame() ?? '');
  assert.match(nextFrame, /Secondary Key: S001/u);
  assert.doesNotMatch(nextFrame, /Secondary Key: S050/u);
  assert.ok(frameRowCount(nextFrame) <= 40, nextFrame);
  instance.unmount();
});
