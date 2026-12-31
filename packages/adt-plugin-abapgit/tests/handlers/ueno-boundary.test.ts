/**
 * R3TR UENO boundary tests
 *
 * UENO is a data-modeler entity type (SD11 data modeler, DM* tables) whose
 * upstream abapGit serializer (zcl_abapgit_object_ueno) is a dedicated typed
 * class, NOT a generic OBJSL object: it dynamic-SELECTs the DM* tables via
 * OBJH/OBJSL runtime metadata and adds the docu parts UENC/UEND/UENE,
 * URL1/URL2/URLC and USPD through in-SAP function modules
 * (LXE_OBJ_DOKU_GET_XSTRING, SDU_DOCU_DELETE). No ADT resource can produce
 * UENO data, and no ADK object model exists for the type, so the former
 * generic OBJSL wildcard registration was data-orphaned AND mis-modeled the
 * upstream serializer — it was removed (WAPA precedent,
 * r3tr-wapa-limu-wapp.md). Verified evidence and the full verdict live in
 * packages/adk/docs/cts-boundaries/limu-docu.md.
 *
 * These tests pin the plugin side of the boundary: NO handler may be
 * registered for UENO. Every assertion below is a strict, non-optional
 * comparison against live registry state so an unexpected registration
 * fails loudly instead of silently satisfying a capability check.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getHandler,
  getSupportedTypes,
  isSupported,
} from '../../src/lib/handlers/registry.ts';

describe('R3TR UENO abapGit boundary', () => {
  it('has no registered handler', () => {
    // Registration boundary — the real pin. The data-modeler entity type has
    // no evidenced SAP-side data source, so no handler may exist until a
    // modeled one does (same discipline as the WAPA boundary). Strict
    // equality without optional chaining: registering ANY handler under
    // this key — including the former data-orphaned wildcard — must fail
    // this test.
    assert.strictEqual(getHandler('UENO'), undefined);
  });

  it('exposes no import/export surface', () => {
    // Capability absence, pinned separately from registration: with no
    // handler, no source-provider hook (getSource/getSources/setSources) or
    // serialize output can exist. The import and export flows both consult
    // the registry surface below, so neither can be fed UENO data through
    // this plugin — the Git-file flows discover metadata files by
    // supported-type extension and would feed any registered handler.
    assert.strictEqual(isSupported('UENO'), false);
    const supported = getSupportedTypes();
    assert.ok(!supported.includes('UENO'));
  });

  it('reports the registry without any UENO-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical UENO
    // subtype lookup ('UENO/SUB') must not resolve to any handler — the
    // main-type fallback must not resurrect a UENO registration.
    assert.strictEqual(getHandler('UENO/SUB'), undefined);
  });
});

// The unknowns below are intentionally marked, not implemented: with no ADT
// resource for the DM* entity data or its DOCU_* docu blocks there is no
// data surface, and guessing the DM* table mapping would corrupt user
// objects. See packages/adk/docs/cts-boundaries/limu-docu.md for the
// evidence table and the upstream zcl_abapgit_object_ueno semantics (DM*
// tables plus per-docu-part blocks, read with LXE_OBJ_DOKU_GET_XSTRING,
// jump target SD11 batch input).
//
// Discriminating behavior (verified during the review-fix self-check):
// temporarily registering a fake handler under the UENO key or under the
// 'UENO/SUB' fallback key makes the corresponding pins above fail loudly in
// the real test file; the fakes were reverted before commit.
describe('UENO abapGit serialization (unknowns)', () => {
  it.todo('serializes a data-modeler entity type with its DM* tables');
  it.todo(
    'folds the UENC/UEND/UENE, URL1/URL2/URLC and USPD docu parts into the UENO document',
  );
  it.todo('roundtrips a data-modeler entity type through fromAbapGit');
});
