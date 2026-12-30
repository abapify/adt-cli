/**
 * R3TR TROB boundary tests
 *
 * R3TR TROB is a SAP S/4HANA migration cockpit (DMC) translation object
 * definition — an LTMOM object with no ADT resource, no upstream abapGit
 * serializer, and no ABAP File Format definition. It is NOT generic E071
 * transport bookkeeping and NOT the adjacent R3TR TOBJ maintenance-object
 * type, whose handler IS registered in this repo. Verified evidence and the
 * full verdict live in packages/adk/docs/cts-boundaries/r3tr-trob-dmc.md.
 *
 * These tests pin the boundary: no handler may exist for TROB until the
 * unknowns marked below are resolved with live evidence.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getHandler, isSupported } from '../../src/lib/handlers/registry.ts';

describe('R3TR TROB abapGit boundary', () => {
  it('has no registered handler', () => {
    assert.strictEqual(getHandler('TROB'), undefined);
    assert.strictEqual(isSupported('TROB'), false);
  });

  it('never aliases the adjacent TOBJ handler', () => {
    // TOBJ (Definition Maintenance and Transport Object, OBJH/OBJS family)
    // is a registered handler for a different object family. TROB is a DMC
    // translation object definition; resolving it through the TOBJ handler
    // would materialize DMC rows as OBJH/OBJT/TOBJ maintenance-object
    // tables. The one-letter distance makes this the discriminating risk.
    const tobjHandler = getHandler('TOBJ');
    assert.ok(tobjHandler, 'TOBJ handler must stay registered');
    assert.strictEqual(tobjHandler?.type, 'TOBJ');
    assert.notStrictEqual(getHandler('TROB')?.type, 'TOBJ');
  });

  it('reports the registry without any TROB-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; 'TROB' has no subtype,
    // so both lookups must agree that TROB is unsupported.
    assert.strictEqual(getHandler('TROB'), getHandler('TROB/SUB'));
  });
});

// The unknowns below are intentionally marked, not implemented: guessing the
// contract or XML shape would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-trob-dmc.md for the evidence table.
//
// Blocked on live evidence: no ADT resource serves DMC/LTMOM objects and no
// upstream abapGit serializer exists, so the .trob.xml file shape is unknown.
// SAP's "Deletable Objects" guide additionally lists TROB as deleted as of
// SPAM/SAINT version 0083.
describe('TROB abapGit serialization (unknowns)', () => {
  it.todo('serializes a DMC translation object definition to an abapGit XML');
  it.todo('roundtrips a DMC translation object definition through fromAbapGit');
});
