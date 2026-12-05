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
