/**
 * R3TR MC02 boundary tests
 *
 * R3TR MC02 is a SAP S/4HANA migration cockpit (DMC) transport object for the
 * staging-tables approach ("Migration Cockpit: Staging" per SAP's own
 * object-type catalog) — an LTMOM object with no ADT resource, no upstream
 * abapGit serializer, and no ABAP File Format definition. It is NOT a
 * message-class subtype: the message-class type is MSAG, with its own ADT
 * surface and its own handler. Verified evidence and the full verdict live in
 * packages/adk/docs/cts-boundaries/r3tr-mc02-dmc.md.
 *
 * These tests pin the plugin side of the boundary: NO handler may be
 * registered for MC02, and the neighboring MSAG message-class registration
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

describe('R3TR MC02 abapGit boundary', () => {
  it('has no registered handler', () => {
    // Registration boundary — the real pin. The DMC staging transport object
    // has no evidenced SAP-side data source, so no handler may exist until a
    // modeled one does (same discipline as the RULE/TROB/VRBL/CNTN/WAPA
    // boundaries). Strict equality without optional chaining: registering ANY
    // handler under this key must fail this test.
    assert.strictEqual(getHandler('MC02'), undefined);
  });

  it('never aliases the MSAG message-class handler', () => {
    // MSAG is a registered handler (message class, T100A/T100) from a
    // different object family. The upstream issue hypothesizes MC02 as a
    // "message-class related subtype" that could fold into MSAG — aliasing
    // MC02 rows into the MSAG handler would materialize DMC staging transport
    // entries as message classes. The "MC02/MSAG" name overlap makes this the
    // discriminating risk.
    //
    // Non-vacuous shape (CNTN review-fix pattern): the pin is the REGISTRY
    // SURFACE, not a lookup of the unregistered key. What these assertions
    // actually pin: no handler may be registered under the MC02 key —
    // including an MC02 registration that copies the MSAG message-class
    // definition — and MSAG must stay registered under its own key. The
    // supported-types list makes any MC02-keyed registration fail loudly.
    // The earlier `notStrictEqual(getHandler('MC02')?.type, 'MSAG')` form
    // would be vacuous: with the handler pinned undefined, the
    // optional-chained lookup is always undefined and the comparison could
    // never fail. Limitation, stated explicitly: replacing the MSAG
    // registration under its own key CANNOT be detected by these
    // registry-surface pins — a handler's type field derives from its
    // registration key, so such a change is an edit to MSAG itself, not an
    // MC02 alias; MSAG's own serializer suite guards that mapping.
    assert.strictEqual(isSupported('MC02'), false);
    const supported = getSupportedTypes();
    assert.ok(!supported.includes('MC02'));
    assert.ok(supported.includes('MSAG'), 'MSAG handler must stay registered');
    assert.strictEqual(getHandler('MSAG')?.type, 'MSAG');
  });

  it('keeps the sibling MC01 migration-cockpit project type unregistered too', () => {
    // MC01 is the catalog's "Migration Cockpit Project" transport object —
    // the nearest migration-cockpit sibling key. No handler exists for it
    // either; a future "fix" that resolves the MC01/MC02 relationship through
    // an alias in either direction would still cross the unverified
    // MC01/MC02 type split. Pinned on the lookup, the capability flag, and
    // the registry keys list (same surface pin as CNTN/SCNT), so any
    // registration shape fails loudly.
    assert.strictEqual(getHandler('MC01'), undefined);
    assert.strictEqual(isSupported('MC01'), false);
    assert.ok(!getSupportedTypes().includes('MC01'));
  });

  it('reports the registry without any MC02-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical MC02
    // subtype lookup ('MC02/SUB') must not resolve to any handler — the
    // main-type fallback must not resurrect an MC02 registration. Strict
    // equality against undefined: an equality-between-lookups form would
    // pass in both the registered and unregistered worlds.
    assert.strictEqual(getHandler('MC02/SUB'), undefined);
  });
});

// The unknowns below are intentionally marked, not implemented: guessing the
// contract or XML shape would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-mc02-dmc.md for the evidence table.
//
// Blocked on live evidence: no ADT resource serves DMC/LTMOM objects (an ADT
// discovery GET filtered for a DMC area confirms absence, documented for the
// family in r3tr-rule-dmc.md) and no upstream abapGit serializer exists, so
// the .mc02.xml file shape is unknown. An LTMOM transport-container export of
// a staging-approach project or the CNV_MC_TPM_MC02/CNV_MC_TPM_CLU table
// layout are required before a handler can be written.
//
// Discriminating behavior (worker's pre-commit self-check, executed against
// the live registry): temporarily registering a fake handler under the MC02
// key, under the 'MC02/SUB' fallback key, or under the MC01 key makes the
// corresponding pins above fail loudly; the fakes existed only in a scratch
// process and were never committed. The MSAG pins pin the registry surface:
// a handler's type field derives from its registration key, so these
// assertions pin that MSAG stays registered under its own key while the
// supported-types list rejects any MC02 registration (a fake under the MC02
// key fails the list pin loudly).
describe('MC02 abapGit serialization (unknowns)', () => {
  it.todo(
    'serializes a migration cockpit staging transport entry to an abapGit XML',
  );
  it.todo(
    'roundtrips a migration cockpit staging transport entry through fromAbapGit',
  );
});
