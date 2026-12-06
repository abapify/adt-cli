import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  ADT_OBJECT_ENDPOINTS,
  objectEndpointForUrl,
} from '../src/lib/object-endpoints';
import { parseResponse } from '../src/lib/parser';

test('recognizes every registered read-only object endpoint family', () => {
  assert.deepEqual(
    ADT_OBJECT_ENDPOINTS.map((endpoint) => endpoint.type).sort(),
    [
      'BDEF',
      'CLAS',
      'DCLS',
      'DDLS',
      'DEVC',
      'DOMA',
      'DTEL',
      'ENHO',
      'ENHS',
      'FUGR',
      'INCL',
      'INTF',
      'MSAG',
      'PROG',
      'SHLP',
      'SRVB',
      'SRVD',
      'TABL',
      'TRAN',
      'TTYP',
      'VIEW',
      'XSLT',
    ],
  );

  for (const endpoint of ADT_OBJECT_ENDPOINTS) {
    const objectUrl = `${endpoint.collectionPath}/z_test_object`;
    assert.equal(objectEndpointForUrl(objectUrl)?.type, endpoint.type);
  }
});

test('matches object endpoints when the URL carries query parameters', () => {
  assert.equal(
    objectEndpointForUrl('/sap/bc/adt/oo/classes?sap-client=100')?.type,
    'CLAS',
  );
  assert.equal(
    objectEndpointForUrl('/sap/bc/adt/oo/classes/zcl_test?version=active')
      ?.type,
    'CLAS',
  );
});

test('ignores malformed JSON link entries with non-string fields', () => {
  const parsed = parseResponse('{"link":{"@_href":42,"@_rel":"item"}}');
  assert.equal(parsed.kind, 'json');
  assert.deepEqual(parsed.links, []);
});

test('parses real class XML fixture as XML metadata', () => {
  const xml = readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-client/fixtures/sap/bc/adt/oo/classes/zcl_age_sample_class.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
  const parsed = parseResponse(xml);
  assert.equal(parsed.kind, 'xml');
  assert.ok(Object.keys(parsed.data).length > 0);
});

test('keeps real ABAP source as text instead of XML-parsing it', () => {
  const source = readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/mcp/source/class.abap',
        import.meta.url,
      ),
    ),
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
