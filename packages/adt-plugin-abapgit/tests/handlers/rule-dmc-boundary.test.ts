/**
 * R3TR RULE boundary tests
 *
 * R3TR RULE is a SAP S/4HANA migration cockpit (DMC) rule definition — an
 * LTMOM object with no ADT resource, no upstream abapGit serializer, and no
 * ABAP File Format definition. It is NOT a DDIC object and NOT an alias of
 * R3TR DRUL (DDIC Dependency Rule). Verified evidence and the full verdict
 * live in packages/adk/docs/cts-boundaries/r3tr-rule-dmc.md.
 *
 * These tests pin the boundary: no handler may exist for RULE until the
 * unknowns marked below are resolved with live evidence.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getHandler, isSupported } from '../../src/lib/handlers/registry.ts';

describe('R3TR RULE abapGit boundary', () => {
  it('has no registered handler', () => {
    assert.strictEqual(getHandler('RULE'), undefined);
    assert.strictEqual(isSupported('RULE'), false);
  });

  it('never aliases the DRUL handler', () => {
    // DRUL is a registered handler (DDIC Dependency Rule, discovery category
    // druldrl) from a different object family. A RULE row resolving to it
    // would materialize DMC migration objects as DDIC dependency rules.
    const drulHandler = getHandler('DRUL');
    assert.ok(drulHandler, 'DRUL handler must stay registered');
    assert.strictEqual(drulHandler?.type, 'DRUL');
    assert.notStrictEqual(getHandler('RULE')?.type, 'DRUL');
  });

  it('reports the registry without any RULE-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; 'RULE' has no subtype,
    // so both lookups must agree that RULE is unsupported.
    assert.strictEqual(getHandler('RULE'), getHandler('RULE/SUB'));
  });
});

// The unknowns below are intentionally marked, not implemented: guessing the
// contract or XML shape would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-rule-dmc.md for the evidence table.
describe.skip(
  'RULE abapGit serialization (unknowns)',
  {
    skip: 'Blocked on live evidence: no ADT resource serves DMC/LTMOM objects (expect an ADT discovery GET filtered for a DMC area to confirm absence) and no upstream abapGit serializer exists, so the .rule.xml file shape is unknown. An LTMOM transport-container export or DMC framework serialization classes are required before a handler can be written.',
  },
  () => {
    it('serializes a DMC rule definition to an abapGit XML', () => {});
    it('roundtrips a DMC rule definition through fromAbapGit', () => {});
  },
);
