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
 * These tests pin the plugin side of the boundary: NO handler may be
 * registered for CNTN, and the neighboring PDTS workflow-task registration
 * must keep its own type key. Every assertion below is a strict, non-optional
 * comparison against live registry state so an unexpected registration or
 * alias fails loudly instead of silently satisfying a capability check.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getHandler,
  getSupportedTypes,
  isSupported,
} from '../../src/lib/handlers/registry.ts';

describe('R3TR CNTN abapGit boundary', () => {
  it('has no registered handler', () => {
    // Registration boundary — the real pin. The DMC sender/recipient container
    // has no evidenced SAP-side data source, so no handler may exist until a
    // modeled one does (same discipline as the RULE/TROB/WAPA boundaries).
    // Strict equality without optional chaining: registering ANY handler
    // under this key must fail this test.
    assert.strictEqual(getHandler('CNTN'), undefined);
  });

  it('never aliases the PDTS workflow-task handler', () => {
    // PDTS (workflow standard task) is a registered handler from a different
    // object family; its upstream serializer embeds a raw workflow CONTAINER
    // XML element inside the task document. The upstream issue frames CNTN as
    // an "SWF/BOR container transport" — aliasing CNTN rows into the PDTS
    // handler would materialize DMC sender/recipient containers as workflow
    // standard tasks. The "container" name overlap makes this the
    // discriminating risk.
    //
    // Non-vacuous shape (review fix): the pin is the REGISTRY SURFACE, not a
    // lookup of the unregistered key. The supported-types list must not
    // contain CNTN while still containing PDTS, and the PDTS registration
    // must keep its own type key — so a CNTN handler registered under (or
    // replacing) the PDTS key fails loudly on either assertion. The earlier
    // `notStrictEqual(getHandler('CNTN')?.type, 'PDTS')` form was vacuous:
    // with the handler pinned undefined, the optional-chained lookup is
    // always undefined and the comparison could never fail.
    assert.strictEqual(isSupported('CNTN'), false);
    const supported = getSupportedTypes();
    assert.ok(!supported.includes('CNTN'));
    assert.ok(supported.includes('PDTS'), 'PDTS handler must stay registered');
    assert.strictEqual(getHandler('PDTS')?.type, 'PDTS');
  });

  it('keeps the near-key SCNT workflow-container type unregistered too', () => {
    // SCNT is the PPF workflow container ("Workflow Container PPF (Definition
    // + Data)") — visually one character from CNTN and the nearest existing
    // workflow-container transport type in the catalog. No handler exists for
    // it either; a future "fix" that resolves CNTN↔SCNT confusion through an
    // alias in either direction would still cross object families. Pinned on
    // the lookup, the capability flag, and the registry keys list (same
    // surface pin as WAPA), so any registration shape fails loudly.
    assert.strictEqual(getHandler('SCNT'), undefined);
    assert.strictEqual(isSupported('SCNT'), false);
    assert.ok(!getSupportedTypes().includes('SCNT'));
  });

  it('reports the registry without any CNTN-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical CNTN
    // subtype lookup ('CNTN/SUB') must not resolve to any handler — the
    // main-type fallback must not resurrect a CNTN registration. Strict
    // equality against undefined: an equality-between-lookups form would
    // pass in both the registered and unregistered worlds.
    assert.strictEqual(getHandler('CNTN/SUB'), undefined);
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
//
// Discriminating behavior (verified during the review-fix self-check):
// temporarily registering a fake handler under the CNTN key, under the
// 'CNTN/SUB' fallback key, or under the SCNT key makes the corresponding
// pins above fail loudly in the real test file; the fakes were reverted
// before commit. The PDTS pins are non-vacuous by construction: they compare
// the live PDTS handler's actual type field (existence pinned by the
// supported-types assertion) against the literal 'PDTS'.
describe('CNTN abapGit serialization (unknowns)', () => {
  it.todo(
    'serializes a DMC sender/recipient container definition to an abapGit XML',
  );
  it.todo(
    'roundtrips a DMC sender/recipient container definition through fromAbapGit',
  );
});
