import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  ADT_OBJECT_ENDPOINTS,
  objectEndpointForUrl,
} from '../src/lib/object-endpoints';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import { matchRoute } from '../src/pages/_routes';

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
      'ENHO/XHH',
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
      'TABL/DS',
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

test('registers typed routes only where implemented', () => {
  const typedRoutes = new Map([
    ['DDLS', '/sap/bc/adt/ddic/ddl/sources/:slug'],
    ['DCLS', '/sap/bc/adt/acm/dcl/sources/:slug'],
    ['SRVD', '/sap/bc/adt/ddic/srvd/sources/:slug'],
    ['BDEF', '/sap/bc/adt/bo/behaviordefinitions/:slug'],
    ['DOMA', '/sap/bc/adt/ddic/domains/:slug'],
    ['DTEL', '/sap/bc/adt/ddic/dataelements/:slug'],
    ['TABL', '/sap/bc/adt/ddic/tables/:slug'],
    ['TABL/DS', '/sap/bc/adt/ddic/structures/:slug'],
    ['TTYP', '/sap/bc/adt/ddic/tabletypes/:slug'],
    ['DEVC', '/sap/bc/adt/packages/:slug'],
    ['SRVB', '/sap/bc/adt/businessservices/bindings/:slug'],
    ['XSLT', '/sap/bc/adt/xslt/transformations/:slug'],
    ['ENHO/XHH', '/sap/bc/adt/enhancements/enhoxhh/:slug'],
  ]);

  for (const endpoint of ADT_OBJECT_ENDPOINTS) {
    const objectUrl = `${endpoint.collectionPath}/z_test_object`;
    const route = matchRoute(objectUrl);
    const expectedPattern = typedRoutes.get(endpoint.type);
    if (expectedPattern) {
      assert.equal(route?.pattern, expectedPattern);
    } else if (
      !['CLAS', 'INTF', 'INCL', 'PROG', 'FUGR', 'MSAG'].includes(endpoint.type)
    ) {
      assert.equal(route, null, `${endpoint.type} unexpectedly has a route`);
    }
  }

  const response = parseResponse(
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="Z_TEST_OBJECT"/>',
  );
  assert.equal(
    selectPageResult({
      url: '/sap/bc/adt/ddic/tables/z_test_object',
      response,
    }).title,
    'TABL Table',
  );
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
