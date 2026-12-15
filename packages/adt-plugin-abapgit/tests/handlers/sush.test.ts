import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AdkAuthorizationDefault } from '@abapify/adk';
import { authHierarchyHandler } from '../../src/lib/handlers/objects/sush.ts';

/**
 * Classic CTS `R3TR SUSH` keys pad the service name to 30 characters with
 * internal ASCII spaces before the two-character type suffix.
 */
const paddedAuthDefaultName = 'ZFM_DEMO_AUTH                 RF';

const authorizationDefaultData = {
  name: paddedAuthDefaultName,
  type: 'SUSH',
  description: 'Test authorization default',
  language: 'EN',
  masterLanguage: 'EN',
  packageRef: { name: 'ZTEST_PACKAGE' },
  displayName: 'Demo authorization default',
  abapLanguageVersion: 'standard',
  usobx: [
    { name: 'ZFM_DEMO_AUTH', type: 'RF', object: 'S_DEMO_A', okFlag: 'X' },
  ],
  usobt: [
    {
      name: 'ZFM_DEMO_AUTH',
      type: 'RF',
      object: 'S_DEMO_A',
      field: 'ACTVT',
      low: '01',
    },
  ],
};

describe('SUSH handler metadata snapshot serialization', () => {
  it('serializes ADK authorization default data into the abapGit sush document', async () => {
    const handler = authHierarchyHandler;
    const files = await handler.serialize(
      { name: paddedAuthDefaultName, dataSync: authorizationDefaultData },
      { sources: {} },
    );

    assert.deepEqual(
      files.map((file) => file.path),
      [
        'zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf.sush.xml',
      ],
    );
    const content = files[0]!.content;
    assert.match(
      content,
      /<DISPLAY_NAME>Demo authorization default<\/DISPLAY_NAME>/,
    );
    assert.match(content, /<USOBX>/);
    assert.match(content, /<NAME>ZFM_DEMO_AUTH<\/NAME>/);
    assert.match(content, /<TYPE>RF<\/TYPE>/);
    assert.match(content, /<OBJECT>S_DEMO_A<\/OBJECT>/);
    assert.match(content, /<OKFLAG>X<\/OKFLAG>/);
    assert.match(content, /<USOBT>/);
    assert.match(content, /<FIELD>ACTVT<\/FIELD>/);
    assert.match(content, /<LOW>01<\/LOW>/);
  });

  it('omits ABAP_LANGUAGE_VERSION for standard abapLanguageVersion evidence', async () => {
    const handler = authHierarchyHandler;
    const files = await handler.serialize(
      { name: 'ZDEMO_SUSH', dataSync: authorizationDefaultData },
      { sources: {} },
    );

    assert.doesNotMatch(files[0]!.content, /<ABAP_LANGUAGE_VERSION/);
  });

  it('maps non-standard abapLanguageVersion evidence to the abapGit code', async () => {
    const handler = authHierarchyHandler;
    const files = await handler.serialize(
      {
        name: 'ZDEMO_SUSH',
        dataSync: {
          ...authorizationDefaultData,
          abapLanguageVersion: 'cloudDevelopment',
        },
      },
      { sources: {} },
    );

    assert.match(
      files[0]!.content,
      /<ABAP_LANGUAGE_VERSION>5<\/ABAP_LANGUAGE_VERSION>/,
    );
  });

  it('serializes raw deserialized sush data without an ADK wrapper', async () => {
    const handler = authHierarchyHandler;
    const raw = {
      name: 'ZDEMO_SUSH',
      displayName: 'Raw authorization default',
      usobx: [{ object: 'S_RAW_OBJ', okFlag: '-' }],
      usobt: [{ object: 'S_RAW_OBJ', field: 'ACTVT', low: '70' }],
    };

    const files = await handler.serialize(raw, { sources: {} });

    const content = files[0]!.content;
    assert.match(
      content,
      /<DISPLAY_NAME>Raw authorization default<\/DISPLAY_NAME>/,
    );
    assert.match(content, /<OBJECT>S_RAW_OBJ<\/OBJECT>/);
    assert.match(content, /<OKFLAG>-<\/OKFLAG>/);
    assert.doesNotMatch(content, /<ABAP_LANGUAGE_VERSION/);
  });

  it('omits empty USOBX and USOBT nodes for defaults without rows', async () => {
    const handler = authHierarchyHandler;
    const files = await handler.serialize(
      {
        name: 'ZEMPTY_SUSH',
        displayName: 'Empty authorization default',
      },
      { sources: {} },
    );

    const content = files[0]!.content;
    assert.match(
      content,
      /<DISPLAY_NAME>Empty authorization default<\/DISPLAY_NAME>/,
    );
    assert.doesNotMatch(content, /<USOBX>/);
    assert.doesNotMatch(content, /<USOBT>/);
  });

  it('serializes an actual loaded AdkAuthorizationDefault instance', async () => {
    const handler = authHierarchyHandler;
    const object = new AdkAuthorizationDefault(
      undefined as never,
      authorizationDefaultData,
    );
    assert.equal(object.isLoaded, true);

    const files = await handler.serialize(object, { sources: {} });

    assert.deepEqual(
      files.map((file) => file.path),
      [
        'zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf.sush.xml',
      ],
    );
    assert.match(
      files[0]!.content,
      /<DISPLAY_NAME>Demo authorization default<\/DISPLAY_NAME>/,
    );
    assert.match(files[0]!.content, /<OBJECT>S_DEMO_A<\/OBJECT>/);
  });

  it('serializes namespaced SUSH keys through the legacy # namespace escaping', async () => {
    const handler = authHierarchyHandler;
    const namespacedName = `${'/DEMO/ZFM_AUTH'.padEnd(30)}RF`;
    const files = await handler.serialize(
      {
        name: namespacedName,
        dataSync: {
          ...authorizationDefaultData,
          name: namespacedName,
          usobx: [
            {
              name: '/DEMO/ZFM_AUTH',
              type: 'RF',
              object: 'S_DEMO_A',
              okFlag: 'X',
            },
          ],
          usobt: [
            {
              name: '/DEMO/ZFM_AUTH',
              type: 'RF',
              object: 'S_DEMO_A',
              field: 'ACTVT',
              low: '01',
            },
          ],
        },
      },
      { sources: {} },
    );

    assert.deepEqual(
      files.map((file) => file.path),
      [`#demo#zfm_auth${'%20'.repeat(16)}rf.sush.xml`],
    );
    assert.match(files[0]!.content, /<NAME>\/DEMO\/ZFM_AUTH<\/NAME>/);
    assert.match(files[0]!.content, /<TYPE>RF<\/TYPE>/);
  });

  it('rejects a SUSH key whose literal % cannot round-trip through the %20 space encoding', async () => {
    const handler = authHierarchyHandler;
    await assert.rejects(
      handler.serialize(
        { name: 'ZDEMO%20RF', displayName: 'Ambiguous spelling' },
        { sources: {} },
      ),
      /literal '%'/,
    );
  });

  it('round-trips the abapGit values shape back to sush data', () => {
    const handler = authHierarchyHandler;
    assert.ok(handler.fromAbapGit);
    const data = handler.fromAbapGit({
      HEAD: {
        DISPLAY_NAME: 'Demo authorization default',
        ABAP_LANGUAGE_VERSION: '5',
      },
      USOBX: {
        item: [
          {
            NAME: 'ZFM_DEMO_AUTH',
            TYPE: 'RF',
            OBJECT: 'S_DEMO_A',
            OKFLAG: 'X',
          },
        ],
      },
      USOBT: {
        item: [
          {
            NAME: 'ZFM_DEMO_AUTH',
            TYPE: 'RF',
            OBJECT: 'S_DEMO_A',
            FIELD: 'ACTVT',
            LOW: '01',
          },
        ],
      },
    });

    assert.equal(data.name, '');
    assert.equal(data.displayName, 'Demo authorization default');
    assert.equal(data.abapLanguageVersion, 'cloudDevelopment');
    assert.deepEqual(data.usobx, [
      { name: 'ZFM_DEMO_AUTH', type: 'RF', object: 'S_DEMO_A', okFlag: 'X' },
    ]);
    assert.deepEqual(data.usobt, [
      {
        name: 'ZFM_DEMO_AUTH',
        type: 'RF',
        object: 'S_DEMO_A',
        field: 'ACTVT',
        low: '01',
        high: undefined,
      },
    ]);
  });
});
