import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { enhoxhhContract } from '@abapify/adt-contracts';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import type { PageResult, ParsedResponse } from '../src/lib/types';
import { objectEndpointForUrl } from '../src/lib/object-endpoints';
import { matchRoute } from '../src/pages/_routes';
import { enhancementImplementationPage } from '../src/pages/sap/bc/adt/enhancements/enhoxhh/[slug]';
import { loadEnhancementImplementation } from '../src/pages/sap/bc/adt/enhancements/enhoxhh/[slug].loader';

const ENHANCEMENT_IMPLEMENTATION_URL =
  '/sap/bc/adt/enhancements/enhoxhh/ze_mock_badi';
const FALLBACK_TITLE = 'ENHO/XHH Enhancement Implementation';

function loadFixture(subtype: 'enhoxhh' | 'enhoxhb' = 'enhoxhh'): string {
  return readFileSync(
    fileURLToPath(
      new URL(
        `../../adt-fixtures/src/fixtures/enhancements/${subtype}/single.xml`,
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function pageResultFor(xml = loadFixture()): PageResult {
  const response = parseResponse(xml);
  const result = enhancementImplementationPage({
    url: ENHANCEMENT_IMPLEMENTATION_URL,
    response,
  });
  assert.ok(
    result,
    'enhancement implementation page did not match its fixture',
  );
  return result;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30));
}

async function renderContent(result: PageResult): Promise<string> {
  const { lastFrame, unmount } = render(result.content as ReactElement);
  await tick();
  const frame = stripVTControlCharacters(lastFrame() ?? '');
  unmount();
  return frame;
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
  assert.equal(
    enhancementImplementationPage({
      url: ENHANCEMENT_IMPLEMENTATION_URL,
      response,
    }),
    null,
  );
  assert.equal(
    selectPageResult({ url: ENHANCEMENT_IMPLEMENTATION_URL, response }).title,
    FALLBACK_TITLE,
  );
}

test('ENHO/XHH fixture is explicitly synthetic because live BTP access was forbidden', () => {
  const fixture = loadFixture();
  assert.match(fixture, /Synthetic/u);
  assert.match(fixture, /BTP Trial/u);
  assert.match(fixture, /HTTP 403/u);
  assert.match(fixture, /cannot yet capture a real\s+response/u);
});

test('ENHO/XHH fixture parses through the existing enhancement implementation contract schema', () => {
  const parsed = enhoxhhContract.bodySchema.parse(loadFixture());
  assert.equal(parsed.enhancementImplementation.name, 'ZE_MOCK_BADI');
  assert.equal(parsed.enhancementImplementation.type, 'ENHO/XHH');
  assert.equal(
    parsed.enhancementImplementation.description,
    'Mock BAdI enhancement implementation',
  );
  assert.equal(parsed.enhancementImplementation.packageRef?.name, '$TMP');
});

test('ENHO/XHH loader returns canonical typed envelope metadata', () => {
  const object = loadEnhancementImplementation(loadFixture());
  assert.equal(object.name, 'ZE_MOCK_BADI');
  assert.equal(object.type, 'ENHO/XHH');
  assert.equal(object.version, 'active');
  assert.equal(object.packageRef?.uri, '/sap/bc/adt/packages/%24tmp');
});

test('ENHO/XHH renders typed metadata only from the schema-shaped fixture', async () => {
  const result = pageResultFor();
  assert.equal(result.title, 'Enhancement Implementation (XHH): ZE_MOCK_BADI');
  assert.equal(result.subtitle, 'active');
  assert.match(result.footer ?? '', /read-only ENHO\/XHH metadata/u);
  assert.match(result.footer ?? '', /declared links only/u);

  const frame = await renderContent(result);
  for (const needle of [
    'Description: Mock BAdI enhancement implementation',
    'Type: ENHO/XHH',
    'Package: $TMP',
    'Responsible: TESTUSER',
    'Version: active',
    'Master Language: EN',
    'Master System: MCK',
    'Language: EN',
    'ABAP Language: standard',
    'Created: TESTUSER · 2025-01-01T12:00:00Z',
    'Changed: TESTUSER · 2025-01-01T12:00:00Z',
  ]) {
    assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
  }
  for (const absent of [
    'BAdI Implementation',
    'Implementing Class',
    'Filter',
    'BADI_IMPL',
  ]) {
    assert.equal(frame.includes(absent), false, `${frame} invented ${absent}`);
  }
});

test('ENHO/XHH exposes package and declared source/hypermedia navigation without write actions', () => {
  const xml = replaceRequired(
    loadFixture(),
    '  <adtcore:packageRef',
    '  <atom:link href="related" rel="http://www.sap.com/adt/relations/related" title="Related Metadata"/>\n  <adtcore:packageRef',
  );
  const result = pageResultFor(xml);
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
  assert.equal(
    byLabel.get('source'),
    `${ENHANCEMENT_IMPLEMENTATION_URL}/source/main`,
  );
  assert.equal(
    byLabel.get('Related Metadata'),
    `${ENHANCEMENT_IMPLEMENTATION_URL}/related`,
  );
  for (const item of result.menu) {
    assert.doesNotMatch(
      item.label,
      /write|edit|activate|delete|create|lock|unlock/iu,
    );
  }
});

test('ENHO/XHH does not invent source navigation when no source link is declared', () => {
  const withoutLinks = loadFixture().replace(
    / {2}<atom:link[\s\S]*?\/>\n/gu,
    '',
  );
  assert.equal(withoutLinks.includes('<atom:link'), false);
  const result = pageResultFor(withoutLinks);
  assert.equal(
    result.menu.some((item) => item.href?.endsWith('/source/main')),
    false,
  );
  assert.equal(
    result.menu.some((item) => item.label === 'source'),
    false,
  );
});

test('ENHO/XHH route selection reaches the typed page at the canonical collection', () => {
  const route = matchRoute(ENHANCEMENT_IMPLEMENTATION_URL);
  assert.ok(route);
  assert.equal(route.pattern, '/sap/bc/adt/enhancements/enhoxhh/:slug');
  const endpoint = objectEndpointForUrl(ENHANCEMENT_IMPLEMENTATION_URL);
  assert.equal(endpoint?.type, 'ENHO/XHH');
  assert.equal(endpoint?.label, 'Enhancement Implementation');

  const response = parseResponse(loadFixture());
  assert.equal(
    selectPageResult({ url: ENHANCEMENT_IMPLEMENTATION_URL, response }).title,
    'Enhancement Implementation (XHH): ZE_MOCK_BADI',
  );
});

test('stale enhobjects and out-of-scope enhoxhb collections are not canonical XHH evidence', () => {
  const staleUrl = '/sap/bc/adt/enhancements/enhobjects/ze_mock_badi';
  assert.equal(objectEndpointForUrl(staleUrl), undefined);
  assert.equal(matchRoute(staleUrl), null);

  const xhbUrl = '/sap/bc/adt/enhancements/enhoxhb/ze_mock_badi';
  assert.equal(objectEndpointForUrl(xhbUrl), undefined);
  assert.equal(matchRoute(xhbUrl), null);
});

test('ENHO/XHH validation control endpoint is never a typed object named validation', () => {
  for (const url of [
    '/sap/bc/adt/enhancements/enhoxhh/validation',
    '/sap/bc/adt/enhancements/enhoxhh/%76alidation',
    '/sap/bc/adt/enhancements/enhoxhh/validation?corrNr=DEVK900001',
  ]) {
    const response = parseResponse(loadFixture());
    assert.equal(
      enhancementImplementationPage({ url, response }),
      null,
      `${url} must not render as a typed object`,
    );
    assert.equal(
      selectPageResult({ url, response }).title,
      FALLBACK_TITLE,
      `${url} must use the generic fallback`,
    );
  }
});

test('ENHO/XHH trailing content after the document element falls back generically', () => {
  assertFallsBackGenerically(`${loadFixture()}junk`);
});

test('ENHO/XHH malformed, wrong-root, wrong-namespace, missing-name, and wrong-subtype payloads fall back generically', () => {
  const malformedResponse: ParsedResponse = {
    raw: '<enh:enhancementImplementation',
    kind: 'xml',
    data: {},
    links: [],
  };
  assert.equal(
    enhancementImplementationPage({
      url: ENHANCEMENT_IMPLEMENTATION_URL,
      response: malformedResponse,
    }),
    null,
  );
  assert.equal(
    selectPageResult({
      url: ENHANCEMENT_IMPLEMENTATION_URL,
      response: malformedResponse,
    }).title,
    FALLBACK_TITLE,
  );

  const wrongNamespace = replaceRequired(
    loadFixture(),
    'xmlns:enh="http://www.sap.com/adt/abapsource/enhancements"',
    'xmlns:enh="urn:not-sap-enhancement"',
  );
  const missingName = replaceRequired(
    loadFixture(),
    '  adtcore:name="ZE_MOCK_BADI"\n',
    '',
  );
  const wrongSubtype = replaceRequired(
    loadFixture(),
    'adtcore:type="ENHO/XHH"',
    'adtcore:type="ENHO/XHB"',
  );
  for (const xml of [
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>',
    wrongNamespace,
    missingName,
    wrongSubtype,
  ]) {
    assertFallsBackGenerically(xml);
  }
});

test('ENHO/XHH validates root namespace rather than prefix spelling', () => {
  const alternatePrefix = replaceRequired(
    loadFixture().replaceAll('enh:', 'sapenh:'),
    'xmlns:enh=',
    'xmlns:sapenh=',
  );
  assert.equal(
    loadEnhancementImplementation(alternatePrefix).name,
    'ZE_MOCK_BADI',
  );
});

test('ENHO/XHB objectData payload is not mistyped as XHH even with boolean-bearing content', () => {
  const xhb = loadFixture('enhoxhb');
  assert.match(xhb, /enho:objectData/u);
  assert.match(xhb, /enho:active="true"/u);
  assertFallsBackGenerically(xhb);
});
