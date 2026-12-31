import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activationVariantHandler } from '../../src/lib/handlers/objects/avar.ts';

/**
 * AVAR cross-compatibility regression tests
 *
 * Upstream abapGit's zcl_abapgit_object_avar serializes an AAB activation
 * variant as a `DESCRIPTION` element plus an `IDS` table of
 * `aab_var_obj_act` rows. The upstream renderer (zcl_abapgit_xml_output)
 * uses plain `CALL TRANSFORMATION id`, which names internal-table row
 * elements after the DDIC line type — so the rows are `<AAB_VAR_OBJ_ACT>`
 * elements (NOT `<item>`), each carrying `NAME` (PROGNAME program name),
 * `OBJECT` (TROBJTYPE object type) and `ACTMODE` (AAB_ID_MODE, INT1 numeric;
 * upstream suppresses initial components, so absent when initial). Verified
 * from the upstream renderer and serializer sources plus the public DDIC
 * structure; see packages/adk/docs/cts-boundaries/r3tr-vrbl-dmc.md.
 *
 * The repo handler previously wrote repo-local `<item>` rows with
 * `OBJ_NAME`/`OBJ_TYPE`/`ACTIVE` fields, so its files were not compatible
 * with upstream abapGit AVAR files. These tests pin the upstream shape in
 * both directions: files produced here carry `<AAB_VAR_OBJ_ACT>` rows and
 * never `<item>`, and an upstream-shaped document (rows with and without
 * ACTMODE) parses back to a non-empty id list.
 */
describe('AVAR handler (upstream abapGit cross-compat)', () => {
  it('serializes IDS rows as AAB_VAR_OBJ_ACT elements with the upstream fields', async () => {
    const handler = activationVariantHandler;

    const files = await handler.serialize({
      name: 'Z_TEST_VARIANT',
      description: 'Cross-compat variant',
      ids: [
        { name: 'Z_TEST_PROGRAM', object: 'PROG', actmode: '1' },
        { name: 'Z_OTHER_PROGRAM', object: 'PROG' },
      ],
    });

    assert.deepEqual(
      files.map((file) => file.path),
      ['z_test_variant.avar.xml'],
    );
    const content = files[0]!.content;
    assert.match(content, /<DESCRIPTION>Cross-compat variant<\/DESCRIPTION>/);
    assert.match(content, /<AAB_VAR_OBJ_ACT>/);
    assert.match(content, /<NAME>Z_TEST_PROGRAM<\/NAME>/);
    assert.match(content, /<OBJECT>PROG<\/OBJECT>/);
    assert.match(content, /<ACTMODE>1<\/ACTMODE>/);
    // Upstream table rows are named after the DDIC line type, never <item>;
    // and the drifted repo-local field names must never reappear.
    assert.doesNotMatch(content, /<item/);
    assert.doesNotMatch(content, /OBJ_NAME|OBJ_TYPE|<ACTIVE/);
  });

  it('round-trips the upstream AAB_VAR_OBJ_ACT rows verbatim through fromAbapGit', async () => {
    const handler = activationVariantHandler;
    assert.ok(handler.fromAbapGit);

    const files = await handler.serialize({
      name: 'Z_TEST_VARIANT',
      description: 'Cross-compat variant',
      ids: [
        { name: 'Z_TEST_PROGRAM', object: 'PROG', actmode: '1' },
        { name: 'Z_OTHER_PROGRAM', object: 'PROG' },
      ],
    });

    const parsed = handler.schema.parse(files[0]!.content);
    const data = handler.fromAbapGit(xmlValues(parsed));
    assert.equal(data.name, '');
    assert.equal(data.description, 'Cross-compat variant');
    assert.ok(data.ids && data.ids.length > 0, 'parsed ids must not be empty');
    assert.deepEqual(data.ids, [
      { name: 'Z_TEST_PROGRAM', object: 'PROG', actmode: '1' },
      { name: 'Z_OTHER_PROGRAM', object: 'PROG', actmode: undefined },
    ]);
  });

  it('parses a real upstream abapGit AVAR document with activation-ID rows', () => {
    const handler = activationVariantHandler;
    assert.ok(handler.fromAbapGit);

    // Upstream shape per zcl_abapgit_object_avar + zcl_abapgit_xml_output:
    // read( 'DESCRIPTION' ), read( 'IDS' ) into aab_var_obj_act_tab rows —
    // rendered by CALL TRANSFORMATION id as <AAB_VAR_OBJ_ACT> elements
    // named after the DDIC line type, with initial components suppressed
    // (the second row has no ACTMODE). ACTMODE is the AAB activation mode
    // (AAB_ID_MODE, INT1 numeric) — passed through as its text form, never
    // interpreted here.
    const upstreamXml = `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_AVAR" serializer_version="v1.0.0">
 <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
   <DESCRIPTION>Upstream variant</DESCRIPTION>
   <IDS>
    <AAB_VAR_OBJ_ACT>
     <NAME>Z_TEST_PROGRAM</NAME>
     <OBJECT>PROG</OBJECT>
     <ACTMODE>1</ACTMODE>
    </AAB_VAR_OBJ_ACT>
    <AAB_VAR_OBJ_ACT>
     <NAME>Z_OTHER_PROGRAM</NAME>
     <OBJECT>PROG</OBJECT>
    </AAB_VAR_OBJ_ACT>
   </IDS>
  </asx:values>
 </asx:abap>
</abapGit>
`;
    const parsed = handler.schema.parse(upstreamXml);
    const data = handler.fromAbapGit(xmlValues(parsed));
    assert.equal(data.description, 'Upstream variant');
    assert.ok(data.ids && data.ids.length > 0, 'parsed ids must not be empty');
    assert.deepEqual(data.ids, [
      { name: 'Z_TEST_PROGRAM', object: 'PROG', actmode: '1' },
      { name: 'Z_OTHER_PROGRAM', object: 'PROG', actmode: undefined },
    ]);
  });

  it('keeps absent ACTMODE values absent instead of inventing a flag', async () => {
    const handler = activationVariantHandler;
    assert.ok(handler.fromAbapGit);

    const files = await handler.serialize({
      name: 'Z_TEST_VARIANT',
      ids: [{ name: 'Z_TEST_PROGRAM', object: 'PROG' }],
    });
    const content = files[0]!.content;
    assert.match(content, /<NAME>Z_TEST_PROGRAM<\/NAME>/);
    assert.doesNotMatch(content, /ACTMODE/);

    const parsed = handler.schema.parse(content);
    const data = handler.fromAbapGit(xmlValues(parsed));
    assert.ok(data.ids && data.ids.length > 0);
    assert.deepEqual(data.ids, [
      { name: 'Z_TEST_PROGRAM', object: 'PROG', actmode: undefined },
    ]);
  });
});

/** Extract the abapGit values object from a parsed schema document. */
function xmlValues(parsed: unknown): unknown {
  assert.ok(parsed && typeof parsed === 'object');
  const abapGit = (parsed as { abapGit?: unknown }).abapGit;
  assert.ok(abapGit && typeof abapGit === 'object');
  const abap = (abapGit as { abap?: unknown }).abap;
  assert.ok(abap && typeof abap === 'object');
  const values = (abap as { values?: unknown }).values;
  assert.ok(values && typeof values === 'object');
  return values;
}
