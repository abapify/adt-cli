import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AdkIcfService } from '@abapify/adk';
import { icfServiceHandler } from '../../src/lib/handlers/objects/sicf.ts';

/**
 * Classic CTS `R3TR SICF` keys pad the ICF service name to 15 characters
 * with internal ASCII spaces before the 25-character parent GUID.
 */
const paddedSicfKey = 'ZMY_ICF_SVC    005056AABBCCDDEEFF0011223';

const httpServiceData = {
  name: paddedSicfKey,
  type: 'HTTP',
  description: 'Test HTTP service',
  language: 'E',
  masterLanguage: 'EN',
  packageRef: { name: 'ZTEST_PACKAGE' },
  icfName: 'ZMY_ICF_SVC',
  icfParentGuid: '005056AABBCCDDEEFF0011223',
  parent: '005056AABBCCDDEEFF0011223',
  url: '/sap/bc/zmy_icf_svc',
  handlerClass: 'ZCL_TEST_HANDLER',
  handlerOrder: '7',
  handlers: [{ handler: 'ZCL_TEST_HANDLER', order: '7' }],
};

describe('SICF handler metadata snapshot serialization', () => {
  it('serializes ADK HTTP service data into the abapGit sicf document', async () => {
    const handler = icfServiceHandler;
    const files = await handler.serialize(
      { name: paddedSicfKey, dataSync: httpServiceData },
      { sources: {} },
    );

    assert.deepEqual(
      files.map((file) => file.path),
      ['zmy_icf_svc%20%20%20%20005056aabbccddeeff0011223.sicf.xml'],
    );
    const content = files[0]!.content;
    assert.match(content, /<URL>\/sap\/bc\/zmy_icf_svc<\/URL>/);
    assert.match(content, /<ICF_NAME>ZMY_ICF_SVC<\/ICF_NAME>/);
    assert.match(
      content,
      /<ICF_PARENT>005056AABBCCDDEEFF0011223<\/ICF_PARENT>/,
    );
    assert.match(content, /<DESCRIPT>Test HTTP service<\/DESCRIPT>/);
    assert.match(content, /<ICFHANDLER>ZCL_TEST_HANDLER<\/ICFHANDLER>/);
    assert.match(content, /<ICFHANDLERORDER>7<\/ICFHANDLERORDER>/);
  });

  it('keeps an unpadded SICF name on one clean filename segment', async () => {
    const handler = icfServiceHandler;
    const files = await handler.serialize(
      { name: 'ZSICF000000000000000000', dataSync: httpServiceData },
      { sources: {} },
    );

    assert.deepEqual(
      files.map((file) => file.path),
      ['zsicf000000000000000000.sicf.xml'],
    );
  });

  it('serializes an actual loaded AdkIcfService instance', async () => {
    const handler = icfServiceHandler;
    const object = new AdkIcfService(undefined as never, httpServiceData);
    assert.equal(object.isLoaded, true);

    const files = await handler.serialize(object, { sources: {} });

    assert.deepEqual(
      files.map((file) => file.path),
      ['zmy_icf_svc%20%20%20%20005056aabbccddeeff0011223.sicf.xml'],
    );
    assert.match(files[0]!.content, /<ICF_NAME>ZMY_ICF_SVC<\/ICF_NAME>/);
  });

  it('rejects a SICF key whose literal % cannot round-trip through the %20 space encoding', async () => {
    const handler = icfServiceHandler;
    await assert.rejects(
      handler.serialize(
        { name: 'ZSICF%20X', icfName: 'ZSICF%20X' },
        { sources: {} },
      ),
      /literal '%'/,
    );
  });

  it('round-trips the abapGit values shape back to HTTP service data', () => {
    const handler = icfServiceHandler;
    assert.ok(handler.fromAbapGit);
    const data = handler.fromAbapGit({
      URL: '/sap/bc/zmy_icf_svc',
      ICFSERVICE: {
        ICF_NAME: 'ZMY_ICF_SVC',
        ICFALTNME: 'ZMY_ICF_SVC',
        ORIG_NAME: 'ZMY_ICF_SVC',
        ICF_PARENT: '005056AABBCCDDEEFF0011223',
      },
      ICFDOCU: {
        ICF_NAME: 'ZMY_ICF_SVC',
        LANGU: 'E',
        DESCRIPT: 'Test HTTP service',
      },
      ICFHANDLER_TABLE: {
        ICFHANDLER: [
          {
            ICF_NAME: 'ZMY_ICF_SVC',
            ICFHANDLER: 'ZCL_TEST_HANDLER',
            ICFHANDLERORDER: '7',
          },
        ],
      },
    });

    assert.equal(data.name, 'ZMY_ICF_SVC');
    assert.equal(data.description, 'Test HTTP service');
    assert.equal(data.url, '/sap/bc/zmy_icf_svc');
    assert.equal(data.parent, '005056AABBCCDDEEFF0011223');
    assert.deepEqual(data.handlers, [
      { handler: 'ZCL_TEST_HANDLER', order: '7' },
    ]);
  });
});
