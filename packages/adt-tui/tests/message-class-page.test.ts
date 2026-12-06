import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { messageClassPage } from '../src/pages/sap/bc/adt/messageclass/[slug]';

const messageClassUrl = '/sap/bc/adt/messageclass/ztest_messages';

function loadMessageClassXml() {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/messageclass/single.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function loadMessageClassPage() {
  const response = parseResponse(loadMessageClassXml());
  const result = messageClassPage({ url: messageClassUrl, response });
  if (!result) {
    throw new Error('Message class page did not match the fixture');
  }
  return result;
}

test('renders typed message class metadata from the real-shaped XML fixture', () => {
  const result = loadMessageClassPage();
  assert.equal(result.title, 'Message Class: ZTEST_MESSAGES');
  assert.equal(result.icon, '💬');
  assert.match(result.footer ?? '', /read-only message class navigation/);
});

test('exposes read-only package navigation without inventing source links', () => {
  const result = loadMessageClassPage();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(
    byLabel.get('Package: ZTEST_PACKAGE'),
    '/sap/bc/adt/packages/ztest_package',
  );
  assert.equal(byLabel.has('Source: main'), false);
  assert.equal(byLabel.has('Object Structure'), false);
});

test('declines message class metadata without a required name', () => {
  const xml = loadMessageClassXml().replace(
    '  adtcore:name="ZTEST_MESSAGES"',
    '',
  );
  const response = parseResponse(xml);
  assert.equal(messageClassPage({ url: messageClassUrl, response }), null);
});
