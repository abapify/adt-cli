/**
 * R3TR CNTN boundary tests
 *
 * R3TR CNTN is a SAP S/4HANA migration cockpit (DMC) sender/recipient container
 * definition — an LTMOM object with no ADT resource, no upstream abapGit
 * serializer, and no ABAP File Format definition. It is NOT an SWF/BOR
 * workflow container: the catalog's workflow-container transport type is SCNT
 * ("Workflow Container PPF"), and workflow containers otherwise ride embedded
 * inside workflow/task definitions (upstream PDTS serializers embed a raw
 * CONTAINER element). Verified evidence and the full verdict live in
 * packages/adk/docs/cts-boundaries/r3tr-cntn-dmc.md.
 *
 * These tests pin the boundary: no handler may exist for CNTN until the
 * unknowns marked below are resolved with live evidence.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getHandler, isSupported } from '../../src/lib/handlers/registry.ts';

describe('R3TR CNTN abapGit boundary', () => {
  it('has no registered handler', () => {
    assert.strictEqual(getHandler('CNTN'), undefined);
    assert.strictEqual(isSupported('CNTN'), false);
  });

  it('never aliases the PDTS workflow-task handler', () => {
    // PDTS (workflow standard task) is a registered handler from a different
    // object family; its upstream serializer embeds a raw workflow CONTAINER
    // XML element inside the task document. The upstream issue frames CNTN as
    // an "SWF/BOR container transport" — aliasing CNTN rows into the PDTS
    // handler would materialize DMC sender/recipient containers as workflow
    // standard tasks. The "container" name overlap makes this the
    // discriminating risk.
    const pdtsHandler = getHandler('PDTS');
    assert.ok(pdtsHandler, 'PDTS handler must stay registered');
    assert.strictEqual(pdtsHandler?.type, 'PDTS');
    assert.notStrictEqual(getHandler('CNTN')?.type, 'PDTS');
  });

  it('keeps the near-key SCNT workflow-container type unregistered too', () => {
    // SCNT is the PPF workflow container ("Workflow Container PPF (Definition
    // + Data)") — visually one character from CNTN and the nearest existing
    // workflow-container transport type in the catalog. No handler exists for
    // it either; a future "fix" that resolves CNTN↔SCNT confusion through an
    // alias in either direction would still cross object families.
    assert.strictEqual(getHandler('SCNT'), undefined);
    assert.strictEqual(isSupported('SCNT'), false);
  });

  it('reports the registry without any CNTN-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; 'CNTN' has no subtype,
    // so both lookups must agree that CNTN is unsupported.
    assert.strictEqual(getHandler('CNTN'), getHandler('CNTN/SUB'));
  });
});

// The unknowns below are intentionally marked, not implemented: guessing the
// contract or XML shape would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-cntn-dmc.md for the evidence table.
//
// Blocked on live evidence: no ADT resource serves DMC/LTMOM objects (an ADT
// discovery GET filtered for a DMC area confirms absence, documented for the
// family in r3tr-rule-dmc.md) and no upstream abapGit serializer exists, so
// the .cntn.xml file shape is unknown. An LTMOM transport-container export or
// DMC framework serialization classes are required before a handler can be
// written.
describe('CNTN abapGit serialization (unknowns)', () => {
  it.todo(
    'serializes a DMC sender/recipient container definition to an abapGit XML',
  );
  it.todo(
    'roundtrips a DMC sender/recipient container definition through fromAbapGit',
  );
});
