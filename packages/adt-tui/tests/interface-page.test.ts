import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseResponse } from '../src/lib/parser';
import { interfacePage } from '../src/pages/sap/bc/adt/oo/interfaces/[slug]';

const interfaceUrl = '/sap/bc/adt/oo/interfaces/zif_sample_interface';

function loadInterfacePage() {
  const xml = readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/oo/interface.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
  const response = parseResponse(xml);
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
