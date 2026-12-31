/**
 * DMC transport-settings sibling boundary tests (RULC / TROC / FVAC / FVAL /
 * CNPC)
 *
 * These five R3TR types are the SAP S/4HANA migration cockpit (DMC) family's
 * "migration settings" rows: RULC ("DMC: Migration Settings of a Rule"), TROC
 * ("DMC: Migration Settings of a Translation Object"), FVAC ("DMC: Migration
 * Settings of a Fixed Value"), FVAL ("DMC: Definition and Standard Variant of
 * a Fixed Value"), and CNPC ("DMC: Migration Settings of a Control
 * Parameter"). Verified from two independent public TADIR compilations (SAP's
 * project-kernseife catalog and the sap-tips compilation, identical short
 * texts) — see the family map in
 * packages/adk/docs/cts-boundaries/r3tr-rule-dmc.md.
 *
 * Like the rest of the DMC/LTMOM family they have no ADT resource, no
 * upstream abapGit serializer, and no ABAP File Format definition, so the
 * transport-source manifest fails them closed
 * (DMC_MIGRATION_OBJECT_UNSUPPORTED) and NO abapGit handler may be
 * registered for any of them. They are also distinct from their definition
 * companions (RULE/TROB/CNPA) and from each other — CNPA ("DMC: Definition of
 * a control parameter") and CNPC are separate types, verified from the same
 * sources.
 *
 * Every assertion below is a strict, non-optional comparison against live
 * registry state so an unexpected registration fails loudly instead of
 * silently satisfying a capability check. Unlike the RULE/VRBL/MC02 tests
 * there is no specific cross-family alias hypothesis to pin (no registered
 * handler has a plausible name overlap with these keys), so the pin is pure
 * registration absence on the registry surface.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getHandler,
  getSupportedTypes,
  isSupported,
} from '../../src/lib/handlers/registry.ts';

const SETTINGS_TYPES = ['RULC', 'TROC', 'FVAC', 'FVAL', 'CNPC'] as const;

describe('DMC transport-settings siblings abapGit boundary', () => {
  it('has no registered handler for any transport-settings type', () => {
    // Registration boundary — the real pin. The DMC settings rows have no
    // evidenced SAP-side data source, so no handler may exist until a
    // modeled one does (same discipline as the RULE/TROB/VRBL/CNTN/MC02/
    // WAPA boundaries). Strict equality without optional chaining:
    // registering ANY handler under any of these keys must fail this test.
    for (const type of SETTINGS_TYPES) {
      assert.strictEqual(getHandler(type), undefined, type);
      assert.strictEqual(isSupported(type), false, type);
      assert.ok(
        !getSupportedTypes().includes(type),
        `${type} must not appear in the supported types list`,
      );
    }
  });

  it('keeps the settings rows distinct from their definition companions', () => {
    // The settings keys must never resolve through a definition-companion
    // alias: RULE, TROB and CNPA are unregistered DMC definitions with their
    // own boundary docs, and a "companion" alias in either direction would
    // still cross the unverified definition-vs-settings split (see the
    // family map's hypothesis note in r3tr-rule-dmc.md).
    for (const type of ['RULE', 'TROB', 'CNPA'] as const) {
      assert.strictEqual(getHandler(type), undefined, type);
      assert.strictEqual(isSupported(type), false, type);
    }
  });

  it('reports the registry without any main-type fallback for the settings keys', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical settings
    // subtype lookup ('RULC/SUB' etc.) must not resolve to any handler — the
    // main-type fallback must not resurrect a settings-row registration.
    for (const type of SETTINGS_TYPES) {
      assert.strictEqual(getHandler(`${type}/SUB`), undefined, type);
    }
  });
});

// The unknowns below are intentionally marked, not implemented: guessing the
// contract or XML shape would corrupt user objects. See the family map in
// packages/adk/docs/cts-boundaries/r3tr-rule-dmc.md for the evidence table.
//
// Blocked on live evidence: no ADT resource serves DMC/LTMOM objects (an ADT
// discovery GET filtered for a DMC area confirms absence, documented for the
// family in r3tr-rule-dmc.md) and no upstream abapGit serializer exists, so
// the file shapes for the settings rows are unknown. An LTMOM
// transport-container export of the settings rows (or the DMC framework's
// table layout for them) is required before a handler can be written.
//
// Discriminating behavior (verified during the review-fix self-check):
// temporarily registering a fake handler under any of the five keys makes
// the registration pins above fail loudly in the real test file; the fakes
// existed only in a scratch process and were never committed.
describe('DMC transport-settings serialization (unknowns)', () => {
  it.todo('serializes a DMC rule settings row (RULC) to an abapGit XML');
  it.todo(
    'serializes a DMC fixed value definition and variant (FVAL) to an abapGit XML',
  );
  it.todo('roundtrips a DMC transport-settings row through fromAbapGit');
});
