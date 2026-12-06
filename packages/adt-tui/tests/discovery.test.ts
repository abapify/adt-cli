import assert from 'node:assert/strict';
import test from 'node:test';
import { groupDiscoveryLinks } from '../src/lib/discovery';

test('groups discovery links into ADT operational areas', () => {
  const groups = groupDiscoveryLinks([
    { href: '/sap/bc/adt/repository/nodestructure', rel: 'repository' },
    { href: '/sap/bc/adt/cts/transportrequests', rel: 'transports' },
    { href: '/sap/bc/adt/core/http/sessions', rel: 'sessions' },
    { href: '/sap/bc/adt/runtime/dumps', rel: 'dumps' },
    { href: '/sap/bc/adt/unknown/service', rel: 'unknown' },
  ]);

  assert.equal(groups.length, 5);
  assert.deepEqual(
    groups.map((group) => [group.key, group.links.length]),
    [
      ['repository', 1],
      ['transport', 1],
      ['runtime', 1],
      ['system', 1],
      ['other', 1],
    ],
  );
});

test('keeps unmatched services visible instead of dropping them', () => {
  const groups = groupDiscoveryLinks([
    { href: '/sap/bc/adt/vendor/extension', rel: 'extension' },
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.key, 'other');
  assert.equal(groups[0]?.links[0]?.href, '/sap/bc/adt/vendor/extension');
});

import { parseResponse } from '../src/lib/parser';

test('extracts app:collection discovery links', () => {
  const parsed = parseResponse(
    `<?xml version="1.0"?><app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom"><app:workspace><app:collection href="/sap/bc/adt/repository/nodestructure"><atom:title>Repository</atom:title></app:collection></app:workspace></app:service>`,
  );
  assert.equal(parsed.links.length, 1);
  assert.equal(parsed.links[0]?.href, '/sap/bc/adt/repository/nodestructure');
  assert.equal(parsed.links[0]?.title, 'Repository');
});
