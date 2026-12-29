/**
 * SKTD (Knowledge Transfer Document) abapGit handler tests
 *
 * KTD objects are XML-only. Validates that:
 *  - handler is registered for 'SKTD'
 *  - serialize produces a single `<name>.sktd.xml` file (no source)
 *  - METADATA carries master language (SAP 1-char code), responsible and
 *    ABAP language version evidenced from the loaded ADK model
 *  - REF_OBJECT carries the reference object URI and description
 *  - /NS/ namespaced names use the legacy `#ns#` filename escaping
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { getHandler } from '../../src/lib/handlers/base.ts';
// Importing the object index triggers auto-registration of all handlers.
import '../../src/lib/handlers/objects/index.ts';

/** ADK-loaded KTD wire fields the fixtures exercise (all runtime-validated). */
interface KtdDocumentFixture {
  name: string;
  description?: string;
  masterLanguage?: string;
  responsible?: string;
  abapLanguageVersion?: string;
  refObjectUri?: string;
  refObject?: {
    uri?: string;
    description?: string;
    type?: string;
    name?: string;
  };
  refObjectDescription?: string;
}

/** Handler input shape: object name plus the ADK-loaded data snapshot. */
interface SktdHandlerFixture {
  name: string;
  dataSync: KtdDocumentFixture;
}

function ktdData(
  overrides: Partial<KtdDocumentFixture> = {},
): KtdDocumentFixture {
  return {
    name: 'ZKT_DEMO_DOC',
    description: 'Demo knowledge transfer document',
    masterLanguage: 'en',
    responsible: 'TESTUSER',
    abapLanguageVersion: 'standard',
    refObject: {
      uri: '/sap/bc/adt/oo/classes/zcl_demo_subject',
      type: 'CLAS/OC',
      name: 'ZCL_DEMO_SUBJECT',
      description: 'Demo subject class',
    },
    ...overrides,
  };
}

function sktdFixture(
  name: string,
  data: KtdDocumentFixture,
): SktdHandlerFixture {
  return { name, dataSync: data };
}

describe('SKTD abapGit handler', () => {
  it('is registered for type "SKTD"', () => {
    const handler = getHandler('SKTD');
    assert.ok(handler, 'Expected SKTD handler to be registered');
    assert.strictEqual(handler!.type, 'SKTD');
    assert.strictEqual(handler!.fileExtension, 'sktd');
  });

  it('serialize produces a single .sktd.xml file (metadata-only)', async () => {
    const handler = getHandler('SKTD');
    assert.ok(handler);

    const files = await handler!.serialize(
      sktdFixture('ZKT_DEMO_DOC', ktdData()),
    );
    const paths = files.map((file) => file.path);

    assert.deepStrictEqual(paths, ['zkt_demo_doc.sktd.xml']);

    const xml = files[0]?.content;
    assert.ok(xml?.includes('<abapGit'));
    assert.ok(xml?.includes('LCL_OBJECT_SKTD'));
    assert.ok(xml?.includes('SKTD'));
    assert.ok(xml?.includes('<MASTER_LANGUAGE>E</MASTER_LANGUAGE>'));
    assert.ok(xml?.includes('<RESPONSIBLE>TESTUSER</RESPONSIBLE>'));
    assert.ok(
      xml?.includes('<URI>/sap/bc/adt/oo/classes/zcl_demo_subject</URI>'),
    );
    assert.ok(xml?.includes('<DESCRIPTION>Demo subject class</DESCRIPTION>'));
    // Standard ABAP language version is the default and stays omitted.
    assert.ok(!xml?.includes('ABAP_LANGUAGE_VERSION'));
  });

  it('serializes the cloud development ABAP language version', async () => {
    const handler = getHandler('SKTD');
    assert.ok(handler);

    const files = await handler!.serialize(
      sktdFixture(
        'ZKT_DEMO_DOC',
        ktdData({ abapLanguageVersion: 'cloudDevelopment' }),
      ),
    );
    const xml = files[0]?.content;

    assert.ok(
      xml?.includes('<ABAP_LANGUAGE_VERSION>5</ABAP_LANGUAGE_VERSION>'),
    );
  });

  it('falls back to refObject evidence when flat fields are absent', async () => {
    const handler = getHandler('SKTD');
    assert.ok(handler);

    const files = await handler!.serialize(
      sktdFixture(
        'ZKT_DEMO_DOC',
        ktdData({
          refObjectUri: undefined,
          refObjectDescription: undefined,
        }),
      ),
    );
    const xml = files[0]?.content;

    assert.ok(
      xml?.includes('<URI>/sap/bc/adt/oo/classes/zcl_demo_subject</URI>'),
    );
    assert.ok(xml?.includes('<DESCRIPTION>Demo subject class</DESCRIPTION>'));
  });

  it('falls back to the document description for the reference object description', async () => {
    const handler = getHandler('SKTD');
    assert.ok(handler);

    const files = await handler!.serialize(
      sktdFixture(
        'ZKT_DEMO_DOC',
        ktdData({
          refObject: { uri: '/sap/bc/adt/oo/classes/zcl_demo_subject' },
        }),
      ),
    );
    const xml = files[0]?.content;

    assert.ok(
      xml?.includes('<URI>/sap/bc/adt/oo/classes/zcl_demo_subject</URI>'),
    );
    assert.ok(
      xml?.includes(
        '<DESCRIPTION>Demo knowledge transfer document</DESCRIPTION>',
      ),
    );
  });

  it('escapes #ns# legacy XML filenames for /NS/ namespaced SKTD documents', async () => {
    const handler = getHandler('SKTD');
    assert.ok(handler);

    const files = await handler!.serialize(
      sktdFixture('/NS/ZKT_DEMO', ktdData({ name: '/NS/ZKT_DEMO' })),
    );

    assert.deepStrictEqual(
      files.map((file) => file.path),
      ['#ns#zkt_demo.sktd.xml'],
    );
    const xml = files[0]?.content;
    assert.ok(
      xml?.includes('<URI>/sap/bc/adt/oo/classes/zcl_demo_subject</URI>'),
    );
  });

  it('fromAbapGit maps SKTD metadata back to ADK data', () => {
    const handler = getHandler('SKTD');
    assert.ok(handler?.fromAbapGit, 'Expected fromAbapGit to be defined');

    const data = handler!.fromAbapGit!({
      SKTD: {
        METADATA: {
          MASTER_LANGUAGE: 'E',
          RESPONSIBLE: 'TESTUSER',
          ABAP_LANGUAGE_VERSION: '5',
        },
        REF_OBJECT: {
          URI: '/sap/bc/adt/oo/classes/zcl_demo_subject',
          DESCRIPTION: 'Demo subject class',
        },
      },
    });

    assert.strictEqual(data.masterLanguage, 'EN');
    assert.strictEqual(data.responsible, 'TESTUSER');
    assert.strictEqual(data.abapLanguageVersion, 'cloudDevelopment');
    assert.strictEqual(
      data.refObjectUri,
      '/sap/bc/adt/oo/classes/zcl_demo_subject',
    );
    assert.strictEqual(data.refObjectDescription, 'Demo subject class');
  });
});
