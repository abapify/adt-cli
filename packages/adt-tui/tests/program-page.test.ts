import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import { programPage } from '../src/pages/sap/bc/adt/programs/programs/[slug]';

const programUrl = '/sap/bc/adt/programs/programs/ztest_program';

function loadProgramXml() {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/programs/program.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function loadProgramPage() {
  const response = parseResponse(loadProgramXml());
  const result = programPage({ url: programUrl, response });
  if (!result) {
    throw new Error('Program page did not match the program fixture');
  }
  return result;
}

test('renders typed program metadata from the real XML fixture', () => {
  const result = loadProgramPage();
  assert.equal(result.title, 'Program: ZTEST_PROGRAM');
  assert.equal(result.icon, '📜');
  assert.match(result.footer ?? '', /read-only program navigation/);
});

test('exposes read-only program source, structure, and package navigation', () => {
  const result = loadProgramPage();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Source: main'), `${programUrl}/source/main`);
  assert.equal(
    byLabel.get('Object Structure'),
    `${programUrl}/objectstructure`,
  );
  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
});

test('declines program metadata without a required name', () => {
  const xml = loadProgramXml().replace('  adtcore:name="ZTEST_PROGRAM"', '');
  const response = parseResponse(xml);
  assert.equal(programPage({ url: programUrl, response }), null);
});

test('declines invalid xs:boolean lexical forms instead of coerced metadata', () => {
  const xml = loadProgramXml().replace(
    'abapsource:fixPointArithmetic="true"',
    'abapsource:fixPointArithmetic="invalid"',
  );
  const response = parseResponse(xml);
  assert.equal(programPage({ url: programUrl, response }), null);
  assert.equal(
    selectPageResult({ url: programUrl, response }).title,
    'PROG Program',
  );
});

test('accepts xs:boolean lexical one and zero', () => {
  const xml = loadProgramXml()
    .replace(
      'abapsource:fixPointArithmetic="true"',
      'abapsource:fixPointArithmetic="1"',
    )
    .replace(
      'abapsource:activeUnicodeCheck="true"',
      'abapsource:activeUnicodeCheck="0"',
    );
  const response = parseResponse(xml);
  const result = programPage({ url: programUrl, response });
  assert.equal(result?.title, 'Program: ZTEST_PROGRAM');
});
