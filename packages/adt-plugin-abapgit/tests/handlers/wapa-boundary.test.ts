/**
 * R3TR WAPA / LIMU WAPP boundary tests
 *
 * WAPP (LIMU) is a BSP web application PART — a page or UI5 repository file
 * inside an owning R3TR WAPA BSP application. Upstream abapGit
 * (zcl_abapgit_object_wapa) folds pages INTO the WAPA document: a WAPP part is
 * never serialized standalone. SAP ADT exposes no BSP application/page
 * workbench resource, so nothing can produce WAPA/WAPP data and the
 * transport-source manifest keeps both rows fail-closed
 * (BSP_OBJECT_UNSUPPORTED / WAPP_BSP_SUBOBJECT_UNSUPPORTED, PR #530).
 *
 * Verified evidence and the full verdict live in
 * packages/adk/docs/cts-boundaries/r3tr-wapa-limu-wapp.md.
 *
 * These tests pin the plugin side of the boundary: NO handler may be
 * registered for WAPA or for the LIMU WAPP key. The former data-orphaned
 * generic OBJSL wildcard registration was removed — a registered handler
 * without a data source is a foot-gun for the Git-file flows, which discover
 * metadata files by supported-type extension and would feed any registered
 * handler. Every assertion below is a strict, non-optional comparison so an
 * unexpected registration fails loudly instead of silently satisfying a
 * capability check.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getHandler,
  getSupportedTypes,
  isSupported,
} from '../../src/lib/handlers/registry.ts';

describe('R3TR WAPA abapGit boundary', () => {
  it('has no registered handler for WAPA', () => {
    // Registration boundary — the real pin. The R3TR WAPA application has no
    // evidenced SAP-side data source, so no handler may exist until a modeled
    // one does (same discipline as the TROB/RULE boundaries). Strict equality
    // without optional chaining: registering ANY handler under this key —
    // including the former data-orphaned wildcard — must fail this test.
    assert.strictEqual(getHandler('WAPA'), undefined);
  });

  it('has no registered handler for the LIMU WAPP key', () => {
    // The same pin for the BSP page-part key: LIMU folds are transport
    // -manifest owner resolution (the shared ADK owner rule), never handler
    // lookup, so a WAPP alias here would silently route BSP page parts
    // through whatever application handler exists.
    assert.strictEqual(getHandler('WAPP'), undefined);
  });

  it('exposes no import/export surface for either key', () => {
    // Capability absence, pinned separately from registration: with no
    // handler, no source-provider hook (getSource/getSources/setSources) or
    // serialize output can exist. The import and export flows both consult
    // the registry surface below, so neither can be fed WAPA/WAPP data
    // through this plugin.
    assert.strictEqual(isSupported('WAPA'), false);
    assert.strictEqual(isSupported('WAPP'), false);
    const supported = getSupportedTypes();
    assert.ok(!supported.includes('WAPA'));
    assert.ok(!supported.includes('WAPP'));
  });

  it('reports the registry without any WAPA-ish main-type fallback', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical WAPA
    // subtype lookup ('WAPA/PAGE') must not resolve to any handler — the
    // main-type fallback must not resurrect a WAPA registration.
    assert.strictEqual(getHandler('WAPA/PAGE'), undefined);
  });
});

// The unknowns below are intentionally marked, not implemented: with no ADT
// resource for BSP applications/pages there is no data surface, and guessing
// the O2* structure mapping would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-wapa-limu-wapp.md for the evidence
// table and the upstream zcl_abapgit_object_wapa semantics (ATTRIBUTES /
// NAVGRAPH / PAGES document plus per-page raw content files, WAPP parts keyed
// by applname + pagekey).
//
// Discriminating behavior (verified during the review-fix self-check):
// temporarily registering a fake handler under either key makes the
// registration pins above fail loudly; the fake was reverted before commit.
describe('WAPA abapGit serialization (unknowns)', () => {
  it.todo('serializes BSP application attributes and navigation graph');
  it.todo(
    'folds LIMU WAPP page parts into the WAPA document with raw page files',
  );
  it.todo('roundtrips a WAPA application with pages through fromAbapGit');
});
