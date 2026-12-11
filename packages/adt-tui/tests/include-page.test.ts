import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import { includePage } from '../src/pages/sap/bc/adt/programs/includes/[slug]';

const includeUrl = '/sap/bc/adt/programs/includes/ztest_include';

function loadIncludeXml() {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/programs/include.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function loadIncludePage() {
  const response = parseResponse(loadIncludeXml());
  const result = includePage({ url: includeUrl, response });
  if (!result) {
    throw new Error('Include page did not match the include fixture');
  }
  return result;
}

test('renders typed include metadata from the real XML fixture', () => {
  const result = loadIncludePage();
  assert.equal(result.title, 'Include: ZTEST_INCLUDE');
  assert.equal(result.icon, '📄');
  assert.match(result.footer ?? '', /read-only include navigation/);
});

test('exposes read-only include source, structure, package, and context navigation', () => {
  const result = loadIncludePage();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Source: main'), `${includeUrl}/source/main`);
  assert.equal(
    byLabel.get('Object Structure'),
    `${includeUrl}/objectstructure`,
  );
  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
  assert.equal(
    byLabel.get('Context: ZTEST_PROGRAM'),
    '/sap/bc/adt/programs/programs/ztest_program',
  );
});

test('declines include metadata without a required name', () => {
  const xml = loadIncludeXml().replace('  adtcore:name="ZTEST_INCLUDE"', '');
  const response = parseResponse(xml);
  assert.equal(includePage({ url: includeUrl, response }), null);
});

test('declines invalid xs:boolean lexical forms instead of coerced metadata', () => {
  const xml = loadIncludeXml().replace(
    'abapsource:fixPointArithmetic="true"',
    'abapsource:fixPointArithmetic="invalid"',
  );
  const response = parseResponse(xml);
  assert.equal(includePage({ url: includeUrl, response }), null);
  assert.equal(
    selectPageResult({ url: includeUrl, response }).title,
    'INCL Include',
  );
});

test('accepts xs:boolean lexical one and zero', () => {
  const xml = loadIncludeXml()
    .replace(
      'abapsource:fixPointArithmetic="true"',
      'abapsource:fixPointArithmetic="1"',
    )
    .replace(
      'abapsource:activeUnicodeCheck="true"',
      'abapsource:activeUnicodeCheck="0"',
    );
  const response = parseResponse(xml);
  const result = includePage({ url: includeUrl, response });
  assert.equal(result?.title, 'Include: ZTEST_INCLUDE');
});
