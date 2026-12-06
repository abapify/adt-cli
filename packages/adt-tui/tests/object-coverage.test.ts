import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ADT_OBJECT_ENDPOINTS,
  objectEndpointForUrl,
} from '../src/lib/object-endpoints';
import { parseResponse } from '../src/lib/parser';

test('recognizes every registered read-only object endpoint family', () => {
  assert.equal(ADT_OBJECT_ENDPOINTS.length, 22);
  assert.equal(new Set(ADT_OBJECT_ENDPOINTS.map((x) => x.type)).size, 22);

  for (const endpoint of ADT_OBJECT_ENDPOINTS) {
    const objectUrl = `${endpoint.collectionPath}/z_test_object`;
    assert.equal(objectEndpointForUrl(objectUrl)?.type, endpoint.type);
  }
});

test('parses real class XML fixture as XML metadata', () => {
  const xml = readFileSync(
    '../adt-client/fixtures/sap/bc/adt/oo/classes/zcl_age_sample_class.xml',
    'utf8',
  );
  const parsed = parseResponse(xml);
  assert.equal(parsed.kind, 'xml');
  assert.ok(Object.keys(parsed.data).length > 0);
});

test('keeps real ABAP source as text instead of XML-parsing it', () => {
  const source = readFileSync(
    '../adt-fixtures/src/fixtures/mcp/source/class.abap',
    'utf8',
  );
  const parsed = parseResponse(source);
  assert.equal(parsed.kind, 'text');
  assert.deepEqual(parsed.data, {});
  assert.deepEqual(parsed.links, []);
});

test('parses JSON object responses without losing payload fields', () => {
  const parsed = parseResponse('{"name":"ZTEST","description":"Test object"}');
  assert.equal(parsed.kind, 'json');
  assert.equal(parsed.data.name, 'ZTEST');
});
