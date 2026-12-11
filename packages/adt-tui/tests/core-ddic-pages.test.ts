import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import type { PageComponent } from '../src/lib/types';
import { matchRoute } from '../src/pages/_routes';
import { domainPage } from '../src/pages/sap/bc/adt/ddic/domains/[slug]';
import { dataElementPage } from '../src/pages/sap/bc/adt/ddic/dataelements/[slug]';
import { tablePage } from '../src/pages/sap/bc/adt/ddic/tables/[slug]';
import { structurePage } from '../src/pages/sap/bc/adt/ddic/structures/[slug]';

interface CoreDdicCase {
  type: string;
  url: string;
  slug: string;
  fixture: string;
  page: PageComponent;
  title: string;
  objectName: string;
  fallbackTitle: string;
  packageLabel: string;
  packageHref: string;
  footerNeedle: string;
  metadataNeedles: string[];
  sourceHref?: string;
}

const PACKAGE_LABEL = 'Package: $TMP';
const PACKAGE_HREF = '/sap/bc/adt/packages/%24tmp';

const cases: CoreDdicCase[] = [
  {
    type: 'DOMA',
    url: '/sap/bc/adt/ddic/domains/zdom_sample',
    slug: 'zdom_sample',
    fixture: 'ddic/domains/single.xml',
    page: domainPage,
    title: 'Domain: ZDOM_SAMPLE',
    objectName: 'ZDOM_SAMPLE',
    fallbackTitle: 'DOMA Domain',
    packageLabel: PACKAGE_LABEL,
    packageHref: PACKAGE_HREF,
    footerNeedle: 'read-only domain navigation',
    metadataNeedles: [
      'Description: Sample domain',
      'Type: DOMA/DD',
      'Package: $TMP',
      'Responsible: DEVELOPER',
      'Master Language: EN',
    ],
  },
  {
    type: 'DTEL',
    url: '/sap/bc/adt/ddic/dataelements/zdtel_sample',
    slug: 'zdtel_sample',
    fixture: 'ddic/dataelements/single.xml',
    page: dataElementPage,
    title: 'Data Element: ZDTEL_SAMPLE',
    objectName: 'ZDTEL_SAMPLE',
    fallbackTitle: 'DTEL Data Element',
    packageLabel: PACKAGE_LABEL,
    packageHref: PACKAGE_HREF,
    footerNeedle: 'read-only data element navigation',
    metadataNeedles: [
      'Description: Sample data element',
      'Type: DTEL/DE',
      'Package: $TMP',
      'Responsible: DEVELOPER',
      'Master Language: EN',
    ],
  },
  {
    type: 'TABL/DT',
    url: '/sap/bc/adt/ddic/tables/ztab',
    slug: 'ztab',
    fixture: 'ddic/tabl/adt-single.xml',
    page: tablePage,
    title: 'Table: ZTAB',
    objectName: 'ZTAB',
    fallbackTitle: 'TABL Table',
    packageLabel: PACKAGE_LABEL,
    packageHref: PACKAGE_HREF,
    sourceHref: '/sap/bc/adt/ddic/tables/ztab/source/main',
    footerNeedle: 'read-only table navigation',
    metadataNeedles: [
      'Description: Mock transparent table',
      'Type: TABL/DT',
      'Package: $TMP',
      'Fixed Point Arithmetic: yes',
      'Active Unicode Check: yes',
    ],
  },
  {
    type: 'TABL/DS',
    url: '/sap/bc/adt/ddic/structures/zstruct_sample',
    slug: 'zstruct_sample',
    fixture: 'ddic/structures/single.xml',
    page: structurePage,
    title: 'Structure: ZSTRUCT_SAMPLE',
    objectName: 'ZSTRUCT_SAMPLE',
    fallbackTitle: 'TABL/DS Structure',
    packageLabel: PACKAGE_LABEL,
    packageHref: PACKAGE_HREF,
    sourceHref: '/sap/bc/adt/ddic/structures/zstruct_sample/source/main',
    footerNeedle: 'read-only structure navigation',
    metadataNeedles: [
      'Description: Sample structure',
      'Type: TABL/DS',
      'Package: $TMP',
      'Fixed Point Arithmetic: yes',
      'Active Unicode Check: yes',
    ],
  },
];

function loadFixture(path: string): string {
  return readFileSync(
    fileURLToPath(
      new URL(`../../adt-fixtures/src/fixtures/${path}`, import.meta.url),
    ),
    'utf8',
  );
}

function pageResultFor(
  testCase: CoreDdicCase,
  xml = loadFixture(testCase.fixture),
) {
  const response = parseResponse(xml);
  const result = testCase.page({ url: testCase.url, response });
  assert.ok(result, `${testCase.type} page did not match its fixture`);
  return result;
}

async function renderContent(result: { content: unknown }): Promise<string> {
  const { lastFrame, unmount } = render(result.content as ReactElement);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const frame = stripVTControlCharacters(lastFrame() ?? '');
  unmount();
  return frame;
}

function schemaValidDomainDetailsXml(fixValueCount = 1): string {
  const fixValues = Array.from({ length: fixValueCount }, (_, index) => {
    const position = index + 1;
    return `<doma:fixValue><doma:position>${position}</doma:position><doma:low>V${position}</doma:low><doma:high></doma:high><doma:text>Value ${position}</doma:text></doma:fixValue>`;
  }).join('');
  return `<doma:domain xmlns:doma="http://www.sap.com/dictionary/domain" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZDOM_DETAIL" adtcore:type="DOMA/DD" adtcore:version="active" adtcore:description="Schema-shaped domain details">
  <doma:content>
    <doma:typeInformation><doma:datatype>CHAR</doma:datatype><doma:length>10</doma:length><doma:decimals>0</doma:decimals></doma:typeInformation>
    <doma:outputInformation><doma:length>10</doma:length><doma:style>normal</doma:style><doma:lowercase>false</doma:lowercase></doma:outputInformation>
    <doma:valueInformation>
      <doma:valueTableRef adtcore:name="ZTAB" adtcore:uri="/sap/bc/adt/ddic/tables/ztab" adtcore:type="TABL/DT" />
      <doma:appendExists>false</doma:appendExists>
      <doma:fixValues>${fixValues}</doma:fixValues>
    </doma:valueInformation>
  </doma:content>
</doma:domain>`;
}

/**
 * Schema-valid contract input for boolean/detail branches. This synthetic
 * boundary input is not fixture evidence for the sparse checked-in DTEL XML.
 */
function schemaValidDataElementDetailsXml(): string {
  return `<blue:wbobj xmlns:blue="http://www.sap.com/wbobj/dictionary/dtel" xmlns:dtel="http://www.sap.com/adt/dictionary/dataelements" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZDTEL_DETAIL" adtcore:type="DTEL/DE" adtcore:version="active" adtcore:description="Schema-shaped data element details">
  <dtel:dataElement>
    <dtel:typeKind>domain</dtel:typeKind>
    <dtel:typeName>ZDOM_DETAIL</dtel:typeName>
    <dtel:dataTypeLengthEnabled>1</dtel:dataTypeLengthEnabled>
    <dtel:dataTypeDecimalsEnabled>0</dtel:dataTypeDecimalsEnabled>
    <dtel:shortFieldLabel>Short</dtel:shortFieldLabel>
    <dtel:deactivateInputHistory>0</dtel:deactivateInputHistory>
    <dtel:changeDocument>false</dtel:changeDocument>
  </dtel:dataElement>
</blue:wbobj>`;
}

test('TABL fixture is explicitly understood as a schema-shaped mock, not live capture', () => {
  const fixture = loadFixture('ddic/tabl/adt-single.xml');
  assert.match(fixture, /[Ss]chema-shaped sanitized mock/u);
  assert.match(fixture, /not a live SAP capture/u);
});

for (const testCase of cases) {
  test(`${testCase.type} renders typed metadata from the checked-in XML fixture`, async () => {
    const result = pageResultFor(testCase);
    assert.equal(result.title, testCase.title);
    assert.equal(result.subtitle, 'active');
    assert.ok(
      result.footer?.includes(testCase.footerNeedle),
      `${result.footer ?? 'missing footer'} lacks ${testCase.footerNeedle}`,
    );

    const frame = await renderContent(result);
    for (const needle of testCase.metadataNeedles) {
      assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
    }
  });

  test(`${testCase.type} exposes truthful package and hypermedia navigation`, () => {
    const result = pageResultFor(testCase);
    const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

    assert.equal(byLabel.get(testCase.packageLabel), testCase.packageHref);
    assert.equal(byLabel.get('Object Structure'), undefined);
    if (testCase.sourceHref) {
      assert.equal(byLabel.get('Source: main'), testCase.sourceHref);
      assert.equal(
        result.menu.filter((item) => item.href === testCase.sourceHref).length,
        1,
      );
    } else {
      assert.equal(byLabel.has('Source: main'), false);
      assert.equal(
        result.menu.some((item) => item.label.startsWith('Source:')),
        false,
      );
    }
    for (const item of result.menu) {
      assert.equal(
        item.href?.includes(`${testCase.slug}/${testCase.slug}/`) ?? false,
        false,
        `duplicated object slug in ${item.href ?? 'back'}`,
      );
    }
  });

  test(`${testCase.type} route selects the typed page`, () => {
    const route = matchRoute(testCase.url);
    assert.ok(route);
    assert.match(route.pattern, /:slug$/u);
    const response = parseResponse(loadFixture(testCase.fixture));
    assert.equal(
      selectPageResult({ url: testCase.url, response }).title,
      testCase.title,
    );
  });

  test(`${testCase.type} malformed and missing-name payloads fall back generically`, () => {
    const wrongRoot = parseResponse(
      '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>',
    );
    assert.equal(
      testCase.page({ url: testCase.url, response: wrongRoot }),
      null,
    );
    assert.equal(
      selectPageResult({ url: testCase.url, response: wrongRoot }).title,
      testCase.fallbackTitle,
    );

    const fixture = loadFixture(testCase.fixture);
    const missingName = parseResponse(
      fixture.replace(` adtcore:name="${testCase.objectName}"`, ''),
    );
    assert.equal(
      testCase.page({ url: testCase.url, response: missingName }),
      null,
    );
    assert.equal(
      selectPageResult({ url: testCase.url, response: missingName }).title,
      testCase.fallbackTitle,
    );
  });
}

for (const testCase of cases.filter((entry) => entry.sourceHref)) {
  test(`${testCase.type} invalid source boolean lexical forms fall back generically`, () => {
    const fixture = loadFixture(testCase.fixture);
    const invalidBoolean = parseResponse(
      fixture.replace(
        /abapsource:fixPointArithmetic="[^"]+"/u,
        'abapsource:fixPointArithmetic="invalid"',
      ),
    );
    assert.equal(
      testCase.page({ url: testCase.url, response: invalidBoolean }),
      null,
    );
    assert.equal(
      selectPageResult({ url: testCase.url, response: invalidBoolean }).title,
      testCase.fallbackTitle,
    );
  });
}

test('DOMA checked-in fixture does not fabricate unparsed detail rows', async () => {
  const result = pageResultFor(cases[0]);
  const frame = await renderContent(result);
  assert.equal(frame.includes('Data Type:'), false);
  assert.equal(frame.includes('Output Style:'), false);
  assert.equal(frame.includes('Fixed Values:'), false);
});

test('DTEL checked-in sparse fixture does not fabricate inner data-element rows', async () => {
  const result = pageResultFor(cases[1]);
  const frame = await renderContent(result);
  assert.equal(frame.includes('Type Kind:'), false);
  assert.equal(frame.includes('Short Label:'), false);
});

test('DOMA renders detail rows only when the canonical schema parses them', async () => {
  const result = pageResultFor(cases[0], schemaValidDomainDetailsXml());
  const frame = await renderContent(result);
  assert.match(frame, /Data Type: CHAR/);
  assert.match(frame, /Data Length: 10/);
  assert.match(frame, /Output Style: normal/);
  assert.match(frame, /Lowercase: no/);
  assert.match(frame, /Value Table: ZTAB/);
  assert.match(frame, /Fixed Values:/);
  assert.match(frame, /1: V1/);
  assert.match(frame, /Value 1/);
});

test('DOMA accepts valid xs:boolean element lexical one and zero', async () => {
  const xml = schemaValidDomainDetailsXml()
    .replace(
      '<doma:lowercase>false</doma:lowercase>',
      '<doma:lowercase>1</doma:lowercase>',
    )
    .replace(
      '<doma:appendExists>false</doma:appendExists>',
      '<doma:appendExists>0</doma:appendExists>',
    );
  const result = pageResultFor(cases[0], xml);
  const frame = await renderContent(result);
  assert.match(frame, /Lowercase: yes/);
  assert.match(frame, /Append Exists: no/);
});

test('DOMA invalid detail boolean lexical forms fall back generically', () => {
  const xml = schemaValidDomainDetailsXml().replace(
    '<doma:lowercase>false</doma:lowercase>',
    '<doma:lowercase>invalid</doma:lowercase>',
  );
  const response = parseResponse(xml);
  assert.equal(domainPage({ url: cases[0].url, response }), null);
  assert.equal(
    selectPageResult({ url: cases[0].url, response }).title,
    cases[0].fallbackTitle,
  );
});

test('DOMA processing instructions do not bypass detail boolean validation', () => {
  const xml = `<?validation enabled="yes"?>${schemaValidDomainDetailsXml().replace(
    '<doma:lowercase>false</doma:lowercase>',
    '<doma:lowercase>invalid</doma:lowercase>',
  )}`;
  const response = parseResponse(xml);
  assert.equal(domainPage({ url: cases[0].url, response }), null);
  assert.equal(
    selectPageResult({ url: cases[0].url, response }).title,
    cases[0].fallbackTitle,
  );
});

test('DTEL renders schema-parsed inner details and valid boolean lexemes', async () => {
  const result = pageResultFor(cases[1], schemaValidDataElementDetailsXml());
  const frame = await renderContent(result);
  assert.match(frame, /Type Kind: domain/);
  assert.match(frame, /Type Name: ZDOM_DETAIL/);
  assert.match(frame, /Length Editable: yes/);
  assert.match(frame, /Decimals Editable: no/);
  assert.match(frame, /Short Label: Short/);
  assert.match(frame, /Input History Off: no/);
  assert.match(frame, /Change Document: no/);
});

test('DTEL invalid detail boolean lexical forms fall back generically', () => {
  const xml = schemaValidDataElementDetailsXml().replace(
    '<dtel:dataTypeLengthEnabled>1</dtel:dataTypeLengthEnabled>',
    '<dtel:dataTypeLengthEnabled>invalid</dtel:dataTypeLengthEnabled>',
  );
  const response = parseResponse(xml);
  assert.equal(dataElementPage({ url: cases[1].url, response }), null);
  assert.equal(
    selectPageResult({ url: cases[1].url, response }).title,
    cases[1].fallbackTitle,
  );
});

test('DTEL repeated scalar detail booleans fall back generically', () => {
  const xml = schemaValidDataElementDetailsXml().replace(
    '<dtel:changeDocument>false</dtel:changeDocument>',
    '<dtel:changeDocument>false</dtel:changeDocument><dtel:changeDocument>false</dtel:changeDocument>',
  );
  const response = parseResponse(xml);
  assert.equal(dataElementPage({ url: cases[1].url, response }), null);
  assert.equal(
    selectPageResult({ url: cases[1].url, response }).title,
    cases[1].fallbackTitle,
  );
});
