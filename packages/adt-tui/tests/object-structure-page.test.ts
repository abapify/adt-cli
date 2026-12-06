import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import { menuWindow } from '../src/lib/PageRenderer';
import {
  objectStructurePage,
  resolveObjectStructureHref,
} from '../src/pages/_ObjectStructurePage';

const structureUrl =
  '/sap/bc/adt/oo/classes/cl_abap_unit_assert/objectstructure';

function loadObjectStructure() {
  const xml = readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/wb/real-object-structure-class.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
  return parseResponse(xml);
}

test('resolves object structure source links without fragments', () => {
  assert.equal(
    resolveObjectStructureHref(
      structureUrl,
      './source/main#start=17,6;end=17,11',
    ),
    '/sap/bc/adt/oo/classes/cl_abap_unit_assert/source/main',
  );
  assert.equal(
    resolveObjectStructureHref(
      structureUrl,
      '/sap/bc/adt/other/source/main#start=1,1',
    ),
    '/sap/bc/adt/other/source/main',
  );
  assert.equal(
    resolveObjectStructureHref(
      `https://sap.example.com${structureUrl}`,
      './source/main#start=17,6',
    ),
    '/sap/bc/adt/oo/classes/cl_abap_unit_assert/source/main',
  );
});

test('renders real object structure XML as a navigable outline', () => {
  const response = loadObjectStructure();
  const result = objectStructurePage({ url: structureUrl, response });
  assert.ok(result);
  assert.equal(result.title, 'Object Structure: CL_ABAP_UNIT_ASSERT');
  assert.equal(result.menu.length, 133);

  const byTrimmedLabel = new Map(
    result.menu.map((item) => [item.label.trim(), item]),
  );
  const abort = byTrimmedLabel.get('ABORT');
  assert.equal(
    abort?.href,
    '/sap/bc/adt/oo/classes/cl_abap_unit_assert/source/main',
  );
  assert.match(abort?.info ?? '', /line 17/);
  assert.ok(byTrimmedLabel.has('CONSTRUCTOR'));
  assert.equal(
    new Set(result.menu.map((item) => item.key)).size,
    result.menu.length,
  );
});

test('selects object structure rendering before the generic fallback', () => {
  const response = loadObjectStructure();
  const result = selectPageResult({ url: structureUrl, response });
  assert.equal(result.title, 'Object Structure: CL_ABAP_UNIT_ASSERT');
});

test('menu window scrolls long outlines around the selection', () => {
  assert.deepEqual(menuWindow(100, 0, 15), [0, 15]);
  assert.deepEqual(menuWindow(100, 20, 15), [13, 28]);
  assert.deepEqual(menuWindow(100, 99, 15), [85, 100]);
  assert.deepEqual(menuWindow(3, 2, 15), [0, 3]);
});

test('accepts object structure attributes with alternate namespace prefixes', () => {
  const xml = readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/wb/real-object-structure-class.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  )
    .replaceAll('adtcore:', 'core:')
    .replace('xmlns:adtcore=', 'xmlns:core=');
  const response = parseResponse(xml);
  const result = objectStructurePage({ url: structureUrl, response });
  assert.equal(result?.title, 'Object Structure: CL_ABAP_UNIT_ASSERT');
});
