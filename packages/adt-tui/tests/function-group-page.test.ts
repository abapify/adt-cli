import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import { functionGroupPage } from '../src/pages/sap/bc/adt/functions/groups/[slug]';

const groupUrl = '/sap/bc/adt/functions/groups/ztest_function_group';

function loadFunctionGroupXml() {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/functions/functionGroup.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function loadFunctionGroupPage() {
  const response = parseResponse(loadFunctionGroupXml());
  const result = functionGroupPage({ url: groupUrl, response });
  if (!result) {
    throw new Error('Function group page did not match the function fixture');
  }
  return result;
}

test('renders typed function group metadata from the real XML fixture', () => {
  const result = loadFunctionGroupPage();
  assert.equal(result.title, 'Function Group: ZTEST_FUNCTION_GROUP');
  assert.equal(result.icon, 'ƒ');
  assert.match(result.footer ?? '', /read-only function group navigation/);
});

test('exposes read-only function group source, structure, and package navigation', () => {
  const result = loadFunctionGroupPage();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Source: main'), `${groupUrl}/source/main`);
  assert.equal(byLabel.get('Object Structure'), `${groupUrl}/objectstructure`);
  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
});

test('declines function group metadata without a required name', () => {
  const xml = loadFunctionGroupXml().replace(
    '  adtcore:name="ZTEST_FUNCTION_GROUP"',
    '',
  );
  const response = parseResponse(xml);
  assert.equal(functionGroupPage({ url: groupUrl, response }), null);
});

test('declines invalid xs:boolean lexical forms instead of coerced metadata', () => {
  const xml = loadFunctionGroupXml().replace(
    'abapsource:fixPointArithmetic="true"',
    'abapsource:fixPointArithmetic="invalid"',
  );
  const response = parseResponse(xml);
  assert.equal(functionGroupPage({ url: groupUrl, response }), null);
  assert.equal(
    selectPageResult({ url: groupUrl, response }).title,
    'FUGR Function Group',
  );
});

test('accepts xs:boolean lexical one and zero', () => {
  const xml = loadFunctionGroupXml()
    .replace(
      'abapsource:fixPointArithmetic="true"',
      'abapsource:fixPointArithmetic="1"',
    )
    .replace(
      'abapsource:activeUnicodeCheck="true"',
      'abapsource:activeUnicodeCheck="0"',
    );
  const response = parseResponse(xml);
  const result = functionGroupPage({ url: groupUrl, response });
  assert.equal(result?.title, 'Function Group: ZTEST_FUNCTION_GROUP');
});
