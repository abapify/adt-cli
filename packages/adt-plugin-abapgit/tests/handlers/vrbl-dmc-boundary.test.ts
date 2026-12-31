/**
 * R3TR VRBL boundary tests
 *
 * R3TR VRBL is a SAP S/4HANA migration cockpit (DMC) variable definition — an
 * LTMOM object with no ADT resource, no upstream abapGit serializer, and no
 * ABAP File Format definition. It is NOT a report variant (VARID/VART): abapGit
 * serializes report variants only as PROG sub-objects (the VARIS element of
 * .prog.xml), and its zcl_abapgit_object_avar reference serializes AAB
 * activation variants (assertions/breakpoints), a different object family.
 * Verified evidence and the full verdict live in
 * packages/adk/docs/cts-boundaries/r3tr-vrbl-dmc.md.
 *
 * These tests pin the boundary: no handler may exist for VRBL until the
 * unknowns marked below are resolved with live evidence.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getHandler,
  getSupportedTypes,
  isSupported,
} from '../../src/lib/handlers/registry.ts';

describe('R3TR VRBL abapGit boundary', () => {
  it('has no registered handler', () => {
    assert.strictEqual(getHandler('VRBL'), undefined);
    assert.strictEqual(isSupported('VRBL'), false);
  });

  it('never aliases the AVAR activation-variant handler', () => {
    // AVAR (AAB activation variants of assertions and breakpoints,
    // cl_aab_variant) is a registered handler for a different object family.
    // The upstream issue proposed an "AVAR-style handler" for VRBL — aliasing
    // VRBL rows into the AVAR handler would materialize DMC variables as AAB
    // activation variants. The near-identical names make this the
    // discriminating risk.
    //
    // Non-vacuous shape (CNTN review-fix pattern, PR #624): the pin is the
    // REGISTRY SURFACE, not a lookup of the unregistered key. What these
    // assertions actually pin: no handler may be registered under the VRBL
    // key — including a VRBL registration that copies the AVAR definition —
    // and AVAR must stay registered under its own key. The supported-types
    // list makes any VRBL-keyed registration fail loudly. The earlier
    // `notStrictEqual(getHandler('VRBL')?.type, 'AVAR')` form was vacuous:
    // with the handler pinned undefined, the optional-chained lookup is
    // always undefined and the comparison could never fail. Limitation,
    // stated explicitly: replacing the AVAR registration under its own key
    // CANNOT be detected by these registry-surface pins — a handler's type
    // field derives from its registration key, so such a change is an edit
    // to AVAR itself, not a VRBL alias; the AVAR cross-compat suite guards
    // that mapping.
    assert.strictEqual(isSupported('VRBL'), false);
    const supported = getSupportedTypes();
    assert.ok(!supported.includes('VRBL'));
    assert.ok(supported.includes('AVAR'), 'AVAR handler must stay registered');
    assert.strictEqual(getHandler('AVAR')?.type, 'AVAR');
  });

  it('reports the registry without any VRBL-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical VRBL
    // subtype lookup ('VRBL/SUB') must not resolve to any handler — the
    // main-type fallback must not resurrect a VRBL registration. Strict
    // equality against undefined: an equality-between-lookups form would
    // pass in both the registered and unregistered worlds.
    assert.strictEqual(getHandler('VRBL/SUB'), undefined);
  });
});

// The unknowns below are intentionally marked, not implemented: guessing the
// contract or XML shape would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-vrbl-dmc.md for the evidence table.
//
// Blocked on live evidence: no ADT resource serves DMC/LTMOM objects and no
// upstream abapGit serializer exists, so the .vrbl.xml file shape is unknown.
// Report variants (VARID/VART), the object family the upstream issue
// mislabeled as VRBL, are serialized by abapGit as PROG sub-objects (the
// VARIS element of .prog.xml) — a future report-variant capability belongs in
// the PROG handler, never in a VRBL type.
describe('VRBL abapGit serialization (unknowns)', () => {
  it.todo('serializes a DMC variable definition to an abapGit XML');
  it.todo('roundtrips a DMC variable definition through fromAbapGit');
});
