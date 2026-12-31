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
import {
  getHandler,
  getSupportedTypes,
  isSupported,
} from '../../src/lib/handlers/registry.ts';

describe('R3TR RULE abapGit boundary', () => {
  it('has no registered handler', () => {
    assert.strictEqual(getHandler('RULE'), undefined);
    assert.strictEqual(isSupported('RULE'), false);
  });

  it('never aliases the DRUL handler', () => {
    // DRUL is a registered handler (DDIC Dependency Rule, discovery category
    // druldrl) from a different object family. A RULE row resolving to it
    // would materialize DMC migration objects as DDIC dependency rules.
    //
    // Non-vacuous shape (CNTN review-fix pattern, PR #624): the pin is the
    // REGISTRY SURFACE, not a lookup of the unregistered key. What these
    // assertions actually pin: no handler may be registered under the RULE
    // key — including a RULE registration that copies the DRUL definition —
    // and DRUL must stay registered under its own key. The supported-types
    // list makes any RULE-keyed registration fail loudly. The earlier
    // `notStrictEqual(getHandler('RULE')?.type, 'DRUL')` form was vacuous:
    // with the handler pinned undefined, the optional-chained lookup is
    // always undefined and the comparison could never fail. Limitation,
    // stated explicitly: replacing the DRUL registration under its own key
    // CANNOT be detected by these registry-surface pins — a handler's type
    // field derives from its registration key, so such a change is an edit
    // to DRUL itself, not a RULE alias; DRUL's own serializer suite guards
    // that mapping.
    assert.strictEqual(isSupported('RULE'), false);
    const supported = getSupportedTypes();
    assert.ok(!supported.includes('RULE'));
    assert.ok(supported.includes('DRUL'), 'DRUL handler must stay registered');
    assert.strictEqual(getHandler('DRUL')?.type, 'DRUL');
  });

  it('reports the registry without any RULE-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical RULE
    // subtype lookup ('RULE/SUB') must not resolve to any handler — the
    // main-type fallback must not resurrect a RULE registration. Strict
    // equality against undefined: an equality-between-lookups form would
    // pass in both the registered and unregistered worlds.
    assert.strictEqual(getHandler('RULE/SUB'), undefined);
  });
});

// The unknowns below are intentionally marked, not implemented: guessing the
// contract or XML shape would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-rule-dmc.md for the evidence table.
//
// Blocked on live evidence: no ADT resource serves DMC/LTMOM objects (an ADT
// discovery GET filtered for a DMC area confirms absence) and no upstream
// abapGit serializer exists, so the .rule.xml file shape is unknown. An LTMOM
// transport-container export or DMC framework serialization classes are
// required before a handler can be written.
describe('RULE abapGit serialization (unknowns)', () => {
  it.todo('serializes a DMC rule definition to an abapGit XML');
  it.todo('roundtrips a DMC rule definition through fromAbapGit');
});
