import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { transformationSchema } from '@abapify/adt-contracts';
import { parseResponse } from '../src/lib/parser';
import { PageRenderer } from '../src/lib/PageRenderer';
import { selectPageResult } from '../src/lib/select-page';
import type { PageResult, ParsedResponse } from '../src/lib/types';
import { matchRoute } from '../src/pages/_routes';
import { transformationPage } from '../src/pages/sap/bc/adt/xslt/transformations/[slug]';
import { loadTransformation } from '../src/pages/sap/bc/adt/xslt/transformations/[slug].loader';
import { objectEndpointForUrl } from '../src/lib/object-endpoints';

const TRANSFORMATION_URL = '/sap/bc/adt/xslt/transformations/zxslt_sample';
const FALLBACK_TITLE = 'XSLT Transformation';

function loadFixture(): string {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/xslt/single.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function pageResultFor(xml = loadFixture()): PageResult {
  const response = parseResponse(xml);
  const result = transformationPage({ url: TRANSFORMATION_URL, response });
  assert.ok(result, 'transformation page did not match its fixture');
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

async function renderFrame(result: PageResult): Promise<{
  frame: string;
  instance: ReturnType<typeof render>;
}> {
  const instance = render(renderPageResult(result));
  Object.defineProperty(instance.stdout, 'rows', {
    value: 50,
    configurable: true,
    writable: true,
  });
  instance.rerender(renderPageResult(result));
  await tick();
  return {
    frame: stripVTControlCharacters(instance.lastFrame() ?? ''),
    instance,
  };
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

function assertFallsBackGenerically(xml: string): void {
  const response = parseResponse(xml);
  assert.equal(transformationPage({ url: TRANSFORMATION_URL, response }), null);
  assert.equal(
    selectPageResult({ url: TRANSFORMATION_URL, response }).title,
    FALLBACK_TITLE,
  );
}

function withoutSourceDeclarations(xml: string): string {
  const sourceLink = `  <atom:link
    href="source/main"
    rel="http://www.sap.com/adt/relations/source"
    type="text/plain"
    etag="202501011200000001"
  />
`;
  return replaceRequired(
    replaceRequired(xml, '  abapsource:sourceUri="source/main"\n', ''),
    sourceLink,
    '',
  );
}

test('XSLT fixture is explicitly synthetic and schema-shaped, not live capture evidence', () => {
  const fixture = loadFixture();
  assert.match(fixture, /Synthetic\/schema-shaped sanitized mock/u);
  assert.match(fixture, /not a live SAP capture/u);
});

test('XSLT fixture parses through the canonical transformation schema', () => {
  const parsed = transformationSchema.parse(loadFixture());
  assert.equal(parsed.transformation.name, 'ZXSLT_SAMPLE');
  assert.equal(parsed.transformation.type, 'XSLT/VT');
  assert.equal(
    parsed.transformation.transformationType,
    'SimpleTransformation',
  );
  assert.equal(parsed.transformation.isGenerated, false);
  assert.equal(parsed.transformation.sourceUri, 'source/main');
  assert.equal(parsed.transformation.packageRef?.name, '$TMP');
});

test('XSLT loader returns canonical typed metadata', () => {
  const object = loadTransformation(loadFixture());
  assert.equal(object.name, 'ZXSLT_SAMPLE');
  assert.equal(object.type, 'XSLT/VT');
  assert.equal(object.transformationType, 'SimpleTransformation');
  assert.equal(object.isGenerated, false);
  assert.equal(object.activeUnicodeCheck, true);
});

test('XSLT renders typed metadata from the checked-in schema-shaped fixture', async () => {
  const result = pageResultFor();
  assert.equal(result.title, 'Transformation: ZXSLT_SAMPLE');
  assert.equal(result.subtitle, 'active');
  assert.match(result.footer ?? '', /read-only transformation navigation/u);

  const { frame, instance } = await renderFrame(result);
  for (const needle of [
    'Description: Sample simple transformation',
    'Type: XSLT/VT',
    'Package: $TMP',
    'Responsible: DEVELOPER',
    'Version: active',
    'Master Language: EN',
    'ABAP Language: Standard ABAP',
    'Fixed Point Arithmetic: no',
    'Active Unicode Check: yes',
    'Transformation Type: SimpleTransformation',
    'Generated: no',
    'Created: DEVELOPER · 2025-01-01T00:00:00Z',
    'Changed: DEVELOPER · 2025-01-01T12:00:00Z',
    'Source: main',
  ]) {
    assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
  }
  instance.unmount();
});

test('XSLT exposes declared source, object-structure, package, and hypermedia navigation only', () => {
  const result = pageResultFor();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(
    byLabel.get('Source: main'),
    `${TRANSFORMATION_URL}/source/main`,
  );
  assert.equal(
    byLabel.get('Object Structure'),
    `${TRANSFORMATION_URL}/objectstructure`,
  );
  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
  assert.equal(
    byLabel.get('versions'),
    `${TRANSFORMATION_URL}/source/main/versions`,
  );
  for (const item of result.menu) {
    assert.doesNotMatch(item.label, /write|edit|activate|delete|create|lock/iu);
  }
});

test('XSLT does not invent source navigation when source is undeclared', async () => {
  const result = pageResultFor(withoutSourceDeclarations(loadFixture()));
  assert.equal(
    result.menu.some((item) => item.label.startsWith('Source:')),
    false,
  );
  assert.equal(
    result.menu.some((item) => item.href?.endsWith('/source/main')),
    false,
  );
  const { frame, instance } = await renderFrame(result);
  assert.equal(frame.includes('Source: main'), false);
  instance.unmount();
});

test('XSLT route selection reaches the typed page at the evidenced collection path', () => {
  const route = matchRoute(TRANSFORMATION_URL);
  assert.ok(route);
  assert.equal(route.pattern, '/sap/bc/adt/xslt/transformations/:slug');
  assert.equal(objectEndpointForUrl(TRANSFORMATION_URL)?.type, 'XSLT');
  const response = parseResponse(loadFixture());
  assert.equal(
    selectPageResult({ url: TRANSFORMATION_URL, response }).title,
    'Transformation: ZXSLT_SAMPLE',
  );
});

test('XSLT stale inverted collection path is not recognized as canonical', () => {
  assert.equal(
    objectEndpointForUrl('/sap/bc/adt/transformations/xslt/zxslt_sample'),
    undefined,
  );
  assert.equal(
    matchRoute('/sap/bc/adt/transformations/xslt/zxslt_sample'),
    null,
  );
});

test('XSLT trailing content after the document element falls back generically', () => {
  const response = parseResponse(`${loadFixture()}junk`);
  assert.equal(transformationPage({ url: TRANSFORMATION_URL, response }), null);
  assert.equal(
    selectPageResult({ url: TRANSFORMATION_URL, response }).title,
    FALLBACK_TITLE,
  );
});

test('XSLT malformed, wrong-root, and missing-name payloads fall back generically', () => {
  const malformedResponse: ParsedResponse = {
    raw: '<trans:transformation',
    kind: 'xml',
    data: {},
    links: [],
  };
  assert.equal(
    transformationPage({
      url: TRANSFORMATION_URL,
      response: malformedResponse,
    }),
    null,
  );
  assert.equal(
    selectPageResult({ url: TRANSFORMATION_URL, response: malformedResponse })
      .title,
    FALLBACK_TITLE,
  );

  for (const xml of [
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>',
    loadFixture().replace('  adtcore:name="ZXSLT_SAMPLE"\n', ''),
  ]) {
    const response = parseResponse(xml);
    assert.equal(
      transformationPage({ url: TRANSFORMATION_URL, response }),
      null,
    );
    assert.equal(
      selectPageResult({ url: TRANSFORMATION_URL, response }).title,
      FALLBACK_TITLE,
    );
  }
});

test('XSLT accepts valid xs:boolean lexical one and zero', async () => {
  const xml = replaceRequired(
    replaceRequired(
      loadFixture(),
      'trans:isGenerated="false"',
      'trans:isGenerated="1"',
    ),
    'abapsource:fixPointArithmetic="false"',
    'abapsource:fixPointArithmetic="0"',
  );
  const { frame, instance } = await renderFrame(pageResultFor(xml));
  assert.match(frame, /Generated: yes/u);
  assert.match(frame, /Fixed Point Arithmetic: no/u);
  instance.unmount();
});

test('XSLT preserves padded valid xs:boolean values', async () => {
  const xml = replaceRequired(
    loadFixture(),
    'trans:isGenerated="false"',
    'trans:isGenerated=" true "',
  );
  const { frame, instance } = await renderFrame(pageResultFor(xml));
  assert.match(frame, /Generated: yes/u);
  instance.unmount();
});

test('XSLT accepts XML whitespace padding and rejects non-XML whitespace padding', () => {
  const xmlWhitespace = replaceRequired(
    loadFixture(),
    'trans:isGenerated="false"',
    'trans:isGenerated="\t true \n"',
  );
  assert.equal(loadTransformation(xmlWhitespace).isGenerated, true);

  const nonXmlWhitespace = replaceRequired(
    loadFixture(),
    'trans:isGenerated="false"',
    'trans:isGenerated="\u00a0true\u00a0"',
  );
  assertFallsBackGenerically(nonXmlWhitespace);
});

test('XSLT validates the transformation root namespace and accepts any SAP-bound prefix', () => {
  const foreignNamespace = replaceRequired(
    loadFixture(),
    'xmlns:trans="http://www.sap.com/adt/transformation"',
    'xmlns:trans="urn:not-sap"',
  );
  assertFallsBackGenerically(foreignNamespace);

  const alternatePrefix = replaceRequired(
    loadFixture().replaceAll('trans:', 'saptr:'),
    'xmlns:trans=',
    'xmlns:saptr=',
  );
  assert.equal(
    loadTransformation(alternatePrefix).transformationType,
    'SimpleTransformation',
  );
});

test('XSLT invalid lexical and enum values fall back generically', () => {
  const invalidReplacements = [
    ['trans:isGenerated="false"', 'trans:isGenerated="invalid"'],
    [
      'abapsource:activeUnicodeCheck="true"',
      'abapsource:activeUnicodeCheck="yes"',
    ],
    [
      'trans:isGenerated="false"',
      'isGenerated="invalid" trans:isGenerated="false"',
    ],
    [
      'trans:isGenerated="false"',
      'isGenerated="true" trans:isGenerated="false"',
    ],
    [
      'trans:transformationType="SimpleTransformation"',
      'trans:transformationType="UnsupportedTransformation"',
    ],
  ] as const;

  for (const [search, replacement] of invalidReplacements) {
    assertFallsBackGenerically(
      replaceRequired(loadFixture(), search, replacement),
    );
  }
});
