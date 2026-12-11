import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import { interfacePage } from '../src/pages/sap/bc/adt/oo/interfaces/[slug]';

const interfaceUrl = '/sap/bc/adt/oo/interfaces/zif_sample_interface';

function loadInterfaceXml() {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/oo/interface.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function loadInterfacePage() {
  const response = parseResponse(loadInterfaceXml());
  const result = interfacePage({ url: interfaceUrl, response });
  if (!result) {
    throw new Error('Interface page did not match the interface fixture');
  }
  return result;
}

test('renders typed interface metadata from the real XML fixture', () => {
  const result = loadInterfacePage();
  assert.equal(result.title, 'Interface: ZIF_SAMPLE_INTERFACE');
  assert.equal(result.icon, '🔌');
  assert.match(result.footer ?? '', /read-only interface navigation/);
});

test('exposes deduplicated read-only interface source navigation', () => {
  const result = loadInterfacePage();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Source: main'), `${interfaceUrl}/source/main`);
  assert.equal(
    byLabel.get('Object Structure'),
    `${interfaceUrl}/objectstructure`,
  );
  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
  assert.equal(
    result.menu.filter((item) => item.href === `${interfaceUrl}/source/main`)
      .length,
    1,
  );
});

test('uses conventional main source when sourceUri is empty', () => {
  const xml = loadInterfaceXml().replace(
    'abapsource:sourceUri="source/main"',
    'abapsource:sourceUri=""',
  );
  const response = parseResponse(xml);
  const result = interfacePage({ url: interfaceUrl, response });
  assert.ok(result);
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));
  assert.equal(byLabel.get('Source: main'), `${interfaceUrl}/source/main`);
});

test('generic page handles interface metadata without a required name', () => {
  const xml = loadInterfaceXml().replace(
    ' adtcore:name="ZIF_SAMPLE_INTERFACE"',
    '',
  );
  const response = parseResponse(xml);
  assert.equal(interfacePage({ url: interfaceUrl, response }), null);
  const fallback = selectPageResult({ url: interfaceUrl, response });
  assert.equal(fallback.title, 'INTF Interface');
});

test('generic page handles whitespace-only interface names', () => {
  const xml = loadInterfaceXml().replace(
    'adtcore:name="ZIF_SAMPLE_INTERFACE"',
    'adtcore:name="   "',
  );
  const response = parseResponse(xml);
  assert.equal(interfacePage({ url: interfaceUrl, response }), null);
  assert.equal(
    selectPageResult({ url: interfaceUrl, response }).title,
    'INTF Interface',
  );
});

test('declines invalid xs:boolean lexical forms instead of coerced metadata', () => {
  const xml = loadInterfaceXml().replace(
    'abapsource:fixPointArithmetic="false"',
    'abapsource:fixPointArithmetic="invalid"',
  );
  const response = parseResponse(xml);
  assert.equal(interfacePage({ url: interfaceUrl, response }), null);
  assert.equal(
    selectPageResult({ url: interfaceUrl, response }).title,
    'INTF Interface',
  );
});

test('declines invalid modeled boolean lexical forms', () => {
  const xml = loadInterfaceXml().replace(
    'abapoo:modeled="false"',
    'abapoo:modeled="yes"',
  );
  const response = parseResponse(xml);
  assert.equal(interfacePage({ url: interfaceUrl, response }), null);
});

test('accepts xs:boolean lexical one and zero', () => {
  const xml = loadInterfaceXml()
    .replace(
      'abapsource:fixPointArithmetic="false"',
      'abapsource:fixPointArithmetic="1"',
    )
    .replace(
      'abapsource:activeUnicodeCheck="false"',
      'abapsource:activeUnicodeCheck="0"',
    );
  const response = parseResponse(xml);
  const result = interfacePage({ url: interfaceUrl, response });
  assert.equal(result?.title, 'Interface: ZIF_SAMPLE_INTERFACE');
});
