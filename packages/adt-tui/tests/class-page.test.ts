import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import { resolveAdtHref } from '../src/lib/resolve-href';
import { classPage } from '../src/pages/sap/bc/adt/oo/classes/[slug]';

const classUrl = '/sap/bc/adt/oo/classes/zcl_age_sample_class';

function loadClassXml() {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-client/fixtures/sap/bc/adt/oo/classes/zcl_age_sample_class.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function loadClassPage() {
  const response = parseResponse(loadClassXml());
  const result = classPage({ url: classUrl, response });
  assert.ok(result);
  return result;
}

test('resolves ADT object-relative hypermedia hrefs', () => {
  assert.equal(
    resolveAdtHref(classUrl, 'includes/definitions'),
    `${classUrl}/includes/definitions`,
  );
  assert.equal(
    resolveAdtHref(classUrl, 'objectstructure'),
    `${classUrl}/objectstructure`,
  );
  assert.equal(
    resolveAdtHref(classUrl, '/sap/bc/adt/packages/%24test'),
    '/sap/bc/adt/packages/%24test',
  );
  assert.equal(
    resolveAdtHref(`https://sap.example.com${classUrl}`, 'objectstructure'),
    `${classUrl}/objectstructure`,
  );
});

test('renders typed class metadata from the real XML fixture', () => {
  const result = loadClassPage();
  assert.equal(result.title, 'Class: ZCL_AGE_SAMPLE_CLASS');
  assert.equal(result.icon, '🔷');
  assert.match(result.footer ?? '', /read-only class navigation/);
});

test('exposes read-only class includes and object structure navigation', () => {
  const result = loadClassPage();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(
    byLabel.get('Source: definitions'),
    `${classUrl}/includes/definitions`,
  );
  assert.equal(
    byLabel.get('Source: implementations'),
    `${classUrl}/includes/implementations`,
  );
  assert.equal(byLabel.get('Source: macros'), `${classUrl}/includes/macros`);
  assert.equal(
    byLabel.get('Source: testclasses'),
    `${classUrl}/includes/testclasses`,
  );
  assert.equal(byLabel.get('Object Structure'), `${classUrl}/objectstructure`);
  assert.equal(
    byLabel.get('Package: $ABAPGIT_EXAMPLES_CLAS'),
    '/sap/bc/adt/packages/%24abapgit_examples_clas',
  );
});

test('generic page handles class metadata without a required name', () => {
  const xml = loadClassXml().replace(
    ' adtcore:name="ZCL_AGE_SAMPLE_CLASS"',
    '',
  );
  const response = parseResponse(xml);
  assert.equal(classPage({ url: classUrl, response }), null);
  const fallback = selectPageResult({ url: classUrl, response });
  assert.equal(fallback.title, 'CLAS Class');
});
