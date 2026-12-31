import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activationVariantHandler } from '../../src/lib/handlers/objects/avar.ts';

/**
 * AVAR cross-compatibility regression tests
 *
 * Upstream abapGit's zcl_abapgit_object_avar serializes an AAB activation
 * variant as a `DESCRIPTION` element plus an `IDS` table whose items mirror
 * the AAB framework structure `aab_var_obj_act` — `NAME`, `OBJECT`,
 * `ACTMODE` (verified from the public upstream source, 2026-12-31; see
 * packages/adk/docs/cts-boundaries/r3tr-vrbl-dmc.md for the family evidence).
 * The repo handler previously wrote repo-local `OBJ_NAME`/`OBJ_TYPE`/`ACTIVE`
 * field names instead, so its files were not field-compatible with upstream
 * abapGit AVAR files. These tests pin the aligned upstream field mapping in
 * both directions: files produced here carry the upstream names, and an
 * upstream-shaped document parses back verbatim.
 */
describe('AVAR handler (upstream abapGit cross-compat)', () => {
  it('serializes IDS items with the upstream NAME/OBJECT/ACTMODE field names', async () => {
    const handler = activationVariantHandler;

    const files = await handler.serialize({
      name: 'Z_TEST_VARIANT',
      description: 'Cross-compat variant',
      ids: [
        { name: 'Z_ASSERT_ID', object: 'Z_CLS_ASSERT', actmode: '1' },
        { name: 'Z_BREAK_ID', object: 'Z_PRG_BREAK', actmode: '0' },
      ],
    });

    assert.deepEqual(
      files.map((file) => file.path),
      ['z_test_variant.avar.xml'],
    );
    const content = files[0]!.content;
    assert.match(content, /<DESCRIPTION>Cross-compat variant<\/DESCRIPTION>/);
    assert.match(content, /<NAME>Z_ASSERT_ID<\/NAME>/);
    assert.match(content, /<OBJECT>Z_CLS_ASSERT<\/OBJECT>/);
    assert.match(content, /<ACTMODE>1<\/ACTMODE>/);
    assert.match(content, /<ACTMODE>0<\/ACTMODE>/);
    // The drifted repo-local field names must never reappear: upstream
    // aab_var_obj_act carries NAME/OBJECT/ACTMODE, not this spelling.
    assert.doesNotMatch(content, /OBJ_NAME|OBJ_TYPE|<ACTIVE/);
  });

  it('round-trips the upstream field mapping verbatim through fromAbapGit', async () => {
    const handler = activationVariantHandler;
    assert.ok(handler.fromAbapGit);

    const files = await handler.serialize({
      name: 'Z_TEST_VARIANT',
      description: 'Cross-compat variant',
      ids: [{ name: 'Z_ASSERT_ID', object: 'Z_CLS_ASSERT', actmode: '1' }],
    });

    const parsed = handler.schema.parse(files[0]!.content);
    const data = handler.fromAbapGit(xmlValues(parsed));
    assert.equal(data.name, '');
    assert.equal(data.description, 'Cross-compat variant');
    assert.deepEqual(data.ids, [
      { name: 'Z_ASSERT_ID', object: 'Z_CLS_ASSERT', actmode: '1' },
    ]);
  });

  it('parses an upstream abapGit AVAR document verbatim', () => {
    const handler = activationVariantHandler;
    assert.ok(handler.fromAbapGit);

    // Upstream shape per zcl_abapgit_object_avar: read( 'DESCRIPTION' ),
    // read( 'IDS' ) into aab_var_obj_act_tab rows (NAME/OBJECT/ACTMODE),
    // replayed through cl_aab_variant->set_id. ACTMODE is the AAB
    // activation mode (AAB_ID_MODE, INT1 numeric) — passed through as its
    // text form, never interpreted here.
    const upstreamXml = `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_AVAR" serializer_version="v1.0.0">
 <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
   <DESCRIPTION>Upstream variant</DESCRIPTION>
   <IDS>
    <item>
     <NAME>Z_ASSERT_ID</NAME>
     <OBJECT>Z_CLS_ASSERT</OBJECT>
     <ACTMODE>1</ACTMODE>
    </item>
   </IDS>
  </asx:values>
 </asx:abap>
</abapGit>
`;
    const parsed = handler.schema.parse(upstreamXml);
    const data = handler.fromAbapGit(xmlValues(parsed));
    assert.equal(data.description, 'Upstream variant');
    assert.deepEqual(data.ids, [
      { name: 'Z_ASSERT_ID', object: 'Z_CLS_ASSERT', actmode: '1' },
    ]);
  });

  it('keeps absent ACTMODE values absent instead of inventing a flag', async () => {
    const handler = activationVariantHandler;
    assert.ok(handler.fromAbapGit);

    const files = await handler.serialize({
      name: 'Z_TEST_VARIANT',
      ids: [{ name: 'Z_ID', object: 'Z_OBJ' }],
    });
    const content = files[0]!.content;
    assert.match(content, /<NAME>Z_ID<\/NAME>/);
    assert.doesNotMatch(content, /ACTMODE/);

    const parsed = handler.schema.parse(content);
    const data = handler.fromAbapGit(xmlValues(parsed));
    assert.deepEqual(data.ids, [
      { name: 'Z_ID', object: 'Z_OBJ', actmode: undefined },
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
