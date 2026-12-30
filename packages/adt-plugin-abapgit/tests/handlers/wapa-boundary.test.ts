/**
 * R3TR WAPA / LIMU WAPP boundary tests
 *
 * WAPP (LIMU) is a BSP web application PART — a page or UI5 repository file
 * inside an owning R3TR WAPA BSP application. Upstream abapGit
 * (zcl_abapgit_object_wapa) folds pages INTO the WAPA document: a WAPP part is
 * never serialized standalone. SAP ADT exposes no BSP application/page
 * workbench resource, so nothing in this repo can produce WAPA/WAPP data and
 * the transport-source manifest keeps both rows fail-closed
 * (BSP_OBJECT_UNSUPPORTED / WAPP_BSP_SUBOBJECT_UNSUPPORTED, PR #530).
 *
 * Verified evidence and the full verdict live in
 * packages/adk/docs/cts-boundaries/r3tr-wapa-limu-wapp.md.
 *
 * These tests pin the plugin side of the boundary: the registered WAPA handler
 * is the data-orphaned generic OBJSL wildcard, and no LIMU WAPP alias may
 * appear in the plugin registry (LIMU folds belong to the ADK owner rule, not
 * to handler lookup).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getHandler, isSupported } from '../../src/lib/handlers/registry.ts';

describe('R3TR WAPA abapGit boundary', () => {
  it('registers only the data-orphaned generic OBJSL wildcard handler', () => {
    const handler = getHandler('WAPA');
    assert.ok(handler, 'the generic WAPA handler stays registered');
    assert.strictEqual(handler?.type, 'WAPA');
    assert.strictEqual(handler?.fileExtension, 'wapa');
  });

  it('maps wildcard table rows with an empty name — no O2* page model', () => {
    // Upstream zcl_abapgit_object_wapa maps typed O2* structures
    // (ATTRIBUTES/NAVGRAPH/PAGES plus per-page raw content files). The in-repo
    // handler is the generic OBJSL passthrough: whatever tables record it
    // receives is spread into the XML values and the name comes back empty —
    // nothing models BSP pages, so no caller can produce a valid WAPA
    // document.
    const handler = getHandler('WAPA');
    const values = { ATTRIBUTES: { APPLNAME: 'Z_UI5_APP' } };
    assert.deepStrictEqual(handler?.fromAbapGit?.(values as never), {
      name: '',
      tables: values,
    });
  });

  it('serializes no source components', () => {
    // A modeled WAPA serializer emits raw page-content files next to the XML
    // (upstream mo_files->add_raw). The wildcard handler defines neither
    // getSource nor getSources nor setSources, so it cannot carry page
    // content at all.
    const handler = getHandler('WAPA');
    assert.strictEqual(handler?.setSources, undefined);
  });

  it('has no LIMU WAPP alias in the plugin registry', () => {
    // LIMU folds are transport-manifest owner resolution (the shared ADK
    // owner rule), not handler lookup. A WAPP alias here would silently route
    // BSP page parts through the wildcard application handler.
    assert.strictEqual(getHandler('WAPP'), undefined);
    assert.strictEqual(isSupported('WAPP'), false);
  });

  it('falls back from a WAPA subtype only to the wildcard main type', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical WAPA
    // subtype lookup ('WAPA/PAGE') must not resolve to a modeled page
    // handler — only the wildcard exists.
    assert.strictEqual(getHandler('WAPA/PAGE'), getHandler('WAPA'));
  });
});

// The unknowns below are intentionally marked, not implemented: with no ADT
// resource for BSP applications/pages there is no data surface, and guessing
// the O2* structure mapping would corrupt user objects. See
// packages/adk/docs/cts-boundaries/r3tr-wapa-limu-wapp.md for the evidence
// table and the upstream zcl_abapgit_object_wapa semantics (ATTRIBUTES /
// NAVGRAPH / PAGES document plus per-page raw content files, WAPP parts keyed
// by applname + pagekey).
describe('WAPA abapGit serialization (unknowns)', () => {
  it.todo('serializes BSP application attributes and navigation graph');
  it.todo(
    'folds LIMU WAPP page parts into the WAPA document with raw page files',
  );
  it.todo('roundtrips a WAPA application with pages through fromAbapGit');
});
