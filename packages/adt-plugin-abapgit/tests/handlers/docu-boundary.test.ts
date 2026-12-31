/**
 * LIMU DOCU boundary tests
 *
 * A LIMU DOCU CTS row is a documentation KEY owned by another repository
 * object (composite name: docu id + owned object key, e.g. `REZPROGRAM` =
 * doc id `RE` + program `ZPROGRAM`). The content lives in the DOKU framework
 * and upstream abapGit reads/writes it exclusively through in-SAP function
 * modules (DOCU_READ/DOCU_UPDATE/DOCU_DEL, zif_abapgit_longtexts,
 * LXE_OBJ_DOKU_GET_XSTRING) and GUI transactions (SE61, SD11) — SAP ADT
 * exposes no owner-independent documentation resource, so nothing can feed a
 * DOCU handler and the transport-source manifest keeps the rows fail-closed
 * (DOCU_SUBOBJECT_UNSUPPORTED, openspec change
 * document-docu-transport-subobject-boundary).
 *
 * Verified evidence and the full verdict live in
 * packages/adk/docs/cts-boundaries/limu-docu.md.
 *
 * These tests pin the plugin side of the boundary: NO handler may be
 * registered under the composite `DOCU` key (including any UENO/UENOS
 * docu-class subtype fallback). The docu-family handlers that DO exist
 * (DOCT/DOCV/DSYS) must never gain a `DOCU` alias: the Git-file flows
 * discover metadata files by supported-type extension and would feed any
 * registered handler. (The former data-orphaned UENO wildcard registration
 * was removed and is pinned by ueno-boundary.test.ts.) Every assertion
 * below is a strict, non-optional comparison so an unexpected registration
 * fails loudly instead of silently satisfying a capability check.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getHandler,
  getSupportedTypes,
  isSupported,
} from '../../src/lib/handlers/registry.ts';

describe('LIMU DOCU abapGit boundary', () => {
  it('has no registered handler for the DOCU composite key', () => {
    // Registration boundary — the real pin. `DOCU` is the CTS transport
    // object type for documentation keys, not an abapGit object type: there
    // is no `.docu.xml` format, and no ADT resource can produce DOKU content
    // for an owner object. Strict equality without optional chaining:
    // registering ANY handler under this key — including a docu-family
    // alias — must fail this test.
    assert.strictEqual(getHandler('DOCU'), undefined);
  });

  it('has no registered handler for the UENO/UENOS docu-class subtype keys', () => {
    // getHandler falls back from 'TABL/DS' to 'TABL'; a hypothetical docu
    // subtype lookup ('DOCU/UENO', 'DOCU/UENOS') must not resolve to any
    // handler through the main-type fallback — a subtype alias would
    // silently route documentation keys through whatever generic handler
    // exists instead of the manifest's fail-closed resolution.
    assert.strictEqual(getHandler('DOCU/UENO'), undefined);
    assert.strictEqual(getHandler('DOCU/UENOS'), undefined);
  });

  it('exposes no import/export surface for the composite key', () => {
    // Capability absence, pinned separately from registration: with no
    // handler, no source-provider hook (getSource/getSources/setSources) or
    // serialize output can exist. The import and export flows both consult
    // the registry surface below, so neither can be fed DOCU data through
    // this plugin — an orphaned `.docu.xml` file in a Git tree is skipped
    // silently by the deserializer's supported-type guard.
    assert.strictEqual(isSupported('DOCU'), false);
    // deepEqual on the filtered registry (not assert.ok(!includes)): on
    // failure the message names the spurious types instead of printing a
    // bare boolean mismatch.
    const supported = getSupportedTypes();
    assert.deepEqual(
      supported.filter((t) => t === 'DOCU' || t.startsWith('DOCU/')),
      [],
      'no DOCU-keyed handler may be registered',
    );
  });
});

// The unknowns below are intentionally marked, not implemented: with no ADT
// resource for DOKU content there is no data surface, and guessing the docu
// id → owner mapping or the DOKIL/DOKHL payload shape would corrupt user
// objects. See packages/adk/docs/cts-boundaries/limu-docu.md for the evidence
// table and the upstream zcl_abapgit_object_doct/docv/ueno semantics.
describe('LIMU DOCU subobject documentation (unknowns)', () => {
  it.todo(
    'serializes UENO/UENOS subobject documentation rows (master language + translations) once an ADT docu read surface exists',
  );
  it.todo(
    'roundtrips docu companion files through fromAbapGit with owner-key fidelity',
  );
});
