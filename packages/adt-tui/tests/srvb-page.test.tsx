import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { parseResponse } from '../src/lib/parser';
import { PageRenderer } from '../src/lib/PageRenderer';
import { selectPageResult } from '../src/lib/select-page';
import type { PageResult, ParsedResponse } from '../src/lib/types';
import { matchRoute } from '../src/pages/_routes';
import { serviceBindingPage } from '../src/pages/sap/bc/adt/businessservices/bindings/[slug]';

const SERVICE_BINDING_URL =
  '/sap/bc/adt/businessservices/bindings/zui_mock_srvb';
const FALLBACK_TITLE = 'SRVB Service Binding';

function loadFixture(): string {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/businessservices/binding.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function pageResultFor(xml = loadFixture()): PageResult {
  const response = parseResponse(xml);
  const result = serviceBindingPage({ url: SERVICE_BINDING_URL, response });
  assert.ok(result, 'service binding page did not match its fixture');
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

function frameRowCount(frame: string): number {
  const rows = frame.split('\n').length;
  return frame.endsWith('\n') ? rows - 1 : rows;
}

test('SRVB fixture is explicitly synthetic and schema-shaped, not live capture evidence', () => {
  const fixture = loadFixture();
  assert.match(fixture, /Synthetic:/u);
  assert.match(fixture, /Shape mirrors the official servicebinding\.xsd/u);
  assert.match(fixture, /to be replaced with a real sanitized SAP response/u);
});

test('SRVB renders typed core, scalar, service, and binding metadata from the checked-in fixture', async () => {
  const result = pageResultFor();
  assert.equal(result.title, 'Service Binding: ZUI_MOCK_SRVB');
  assert.equal(result.subtitle, 'active');
  assert.match(result.footer ?? '', /read-only service binding metadata/u);

  const frame = await renderContent(result);
  for (const needle of [
    'Description: Mock RAP service binding',
    'Type: SRVB/SVB',
    'Package: $TMP',
    'Responsible: TESTUSER',
    'Contract: ODATA_V4',
    'Release Supported: yes',
    'Published: no',
    'Repair: no',
    'Binding Created: yes',
    'Service Definition: ZUI_MOCK_SRVD',
    'Service Definition Type: SRVD/SRV',
    'Binding Type: odataV4',
    'Binding Version: 4',
    'Binding Category: odata_v4_ui',
    'Services:',
    'Service: ZUI_MOCK_SRVB_O4',
    'Version: 0001 · Release State: NOT_RELEASED · Service Definition: ZUI_MOCK_SRVD',
  ]) {
    assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
  }
});

test('SRVB route selection reaches the typed page', () => {
  const route = matchRoute(SERVICE_BINDING_URL);
  assert.ok(route);
  assert.equal(route.pattern, '/sap/bc/adt/businessservices/bindings/:slug');
  const response = parseResponse(loadFixture());
  assert.equal(
    selectPageResult({ url: SERVICE_BINDING_URL, response }).title,
    'Service Binding: ZUI_MOCK_SRVB',
  );
});

test('SRVB trailing content after the document element falls back generically', () => {
  const response = parseResponse(`${loadFixture()}junk`);
  assert.equal(
    serviceBindingPage({ url: SERVICE_BINDING_URL, response }),
    null,
  );
  assert.equal(
    selectPageResult({ url: SERVICE_BINDING_URL, response }).title,
    FALLBACK_TITLE,
  );
});

test('SRVB malformed, wrong-root, and missing-name payloads fall back generically', () => {
  const malformedResponse: ParsedResponse = {
    raw: '<srvb:serviceBinding',
    kind: 'xml',
    data: {},
    links: [],
  };
  assert.equal(
    serviceBindingPage({
      url: SERVICE_BINDING_URL,
      response: malformedResponse,
    }),
    null,
  );
  assert.equal(
    selectPageResult({ url: SERVICE_BINDING_URL, response: malformedResponse })
      .title,
    FALLBACK_TITLE,
  );

  for (const xml of [
    '<srvb:serviceBinding xmlns:srvb="http://www.sap.com/adt/ddic/ServiceBindings" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>',
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>',
    loadFixture().replace(' adtcore:name="ZUI_MOCK_SRVB"', ''),
  ]) {
    const response = parseResponse(xml);
    assert.equal(
      serviceBindingPage({ url: SERVICE_BINDING_URL, response }),
      null,
    );
    assert.equal(
      selectPageResult({ url: SERVICE_BINDING_URL, response }).title,
      FALLBACK_TITLE,
    );
  }
});

const FIXTURE_ROOT_BOOLEAN_VALUES = {
  releaseSupported: 'true',
  published: 'false',
  repair: 'false',
  bindingCreated: 'true',
} as const;

for (const attribute of [
  'releaseSupported',
  'published',
  'repair',
  'bindingCreated',
] as const) {
  test(`SRVB invalid root boolean ${attribute} falls back generically`, () => {
    const fixture = loadFixture();
    const xml = fixture.replace(
      `srvb:${attribute}="${FIXTURE_ROOT_BOOLEAN_VALUES[attribute]}"`,
      `srvb:${attribute}="invalid"`,
    );
    assert.notEqual(xml, fixture);
    const response = parseResponse(xml);
    assert.equal(
      serviceBindingPage({ url: SERVICE_BINDING_URL, response }),
      null,
    );
    assert.equal(
      selectPageResult({ url: SERVICE_BINDING_URL, response }).title,
      FALLBACK_TITLE,
    );
  });
}

test('SRVB accepts valid xs:boolean attribute lexical one and zero', async () => {
  const xml = loadFixture()
    .replace('srvb:releaseSupported="true"', 'srvb:releaseSupported="1"')
    .replace('srvb:published="false"', 'srvb:published="0"')
    .replace('srvb:repair="false"', 'srvb:repair="0"')
    .replace('srvb:bindingCreated="true"', 'srvb:bindingCreated="1"');
  const frame = await renderContent(pageResultFor(xml));
  assert.match(frame, /Release Supported: yes/u);
  assert.match(frame, /Published: no/u);
  assert.match(frame, /Repair: no/u);
  assert.match(frame, /Binding Created: yes/u);
});

test('SRVB exposes package and declared hypermedia navigation without source or write actions', () => {
  const xml = loadFixture().replace(
    '  <adtcore:packageRef',
    '  <atom:link href="/sap/bc/adt/businessservices/bindings/zui_mock_srvb/related" rel="http://www.sap.com/adt/relations/related" title="Related Metadata"/>\n  <adtcore:packageRef',
  );
  const result = pageResultFor(xml);
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
  assert.equal(
    byLabel.get('Related Metadata'),
    '/sap/bc/adt/businessservices/bindings/zui_mock_srvb/related',
  );
  for (const item of result.menu) {
    assert.doesNotMatch(
      item.label,
      /source|publish|unpublish|write|edit|activate|delete|create/iu,
    );
  }
});

test('SRVB empty implementation reference is neither a row nor a navigation link', async () => {
  const result = pageResultFor();
  const frame = await renderContent(result);
  assert.equal(frame.includes('Implementation'), false);
  assert.equal(
    result.menu.some((item) => item.label.includes('Implementation')),
    false,
  );
  assert.equal(
    result.menu.some((item) => item.href === ''),
    false,
  );
});

function schemaValidServicesXml(serviceCount: number): string {
  const fixture = loadFixture();
  const servicesMatch = fixture.match(
    /<srvb:services[\s\S]*?<\/srvb:services>/u,
  );
  assert.ok(servicesMatch, 'fixture lacks a services block');
  const services = Array.from({ length: serviceCount }, (_, index) =>
    servicesMatch[0].replace(
      'srvb:name="ZUI_MOCK_SRVB_O4"',
      `srvb:name="ZUI_WINDOW_${String(index + 1).padStart(3, '0')}"`,
    ),
  ).join('\n  ');
  return fixture.replace(servicesMatch[0], services);
}

test('SRVB service collections use the shared adaptive bounded detail window', async () => {
  const result = pageResultFor(schemaValidServicesXml(50));
  const instance = render(renderPageResult(result));
  setStdoutRows(instance, 40);
  instance.rerender(renderPageResult(result));
  await tick();

  const frame = stripVTControlCharacters(instance.lastFrame() ?? '');
  assert.match(frame, /rows 1–17 of 111/u);
  assert.match(frame, /↓ 94 more rows/u);
  assert.match(frame, /Description: Mock RAP service binding/u);
  assert.match(frame, /Contract: ODATA_V4/u);
  assert.match(frame, /Service: ZUI_WINDOW_003/u);
  assert.doesNotMatch(frame, /Service: ZUI_WINDOW_004/u);
  assert.ok(frameRowCount(frame) <= 40, frame);
  instance.unmount();
});

test('SRVB repeated identical service content shapes do not duplicate React keys', async () => {
  const fixture = loadFixture();
  const contentMatch = fixture.match(/<srvb:content[\s\S]*?<\/srvb:content>/u);
  assert.ok(contentMatch, 'fixture lacks service content');
  const xml = fixture.replace(
    contentMatch[0],
    `${contentMatch[0]}\n    ${contentMatch[0]}`,
  );
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  };
  try {
    const frame = await renderContent(pageResultFor(xml));
    const contentRows = frame
      .split('\n')
      .filter((line) =>
        line.includes(
          'Version: 0001 · Release State: NOT_RELEASED · Service Definition: ZUI_MOCK_SRVD',
        ),
      );
    assert.equal(contentRows.length, 2);
  } finally {
    console.error = originalError;
  }
  assert.equal(
    errors.some((entry) => entry.includes('same key')),
    false,
    errors.join('\n'),
  );
});
