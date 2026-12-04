import { describe, expect, it, vi } from 'vitest';
import { authObject as authObjectSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import { AdkObjectSet } from '../src/base/object-set';
import {
  getKindForType,
  getObjectUri,
  resolveType,
} from '../src/base/registry';
import { AdkAuthorizationObject } from '../src/objects/repository/suso';

const authorizationObjectXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Minimal official-schema-derived test evidence; not a live SAP capture. -->
<suso:suso xmlns:suso="http://www.sap.com/iam/suso"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="ZTEST_AUTH"
  adtcore:type="SUSO/B"
  adtcore:description="Test authorization object"
  adtcore:language="EN"
  adtcore:masterLanguage="EN"
  adtcore:responsible="TESTER"
  adtcore:masterSystem="TST">
  <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
  <suso:content>
    <suso:objectClassName>ZCLS</suso:objectClassName>
    <suso:objectClassDescription>Test class</suso:objectClassDescription>
    <suso:abapLanguageVersion>standard</suso:abapLanguageVersion>
    <suso:su22TraceFlag></suso:su22TraceFlag><suso:criticality></suso:criticality>
    <suso:privileged></suso:privileged><suso:ownContext></suso:ownContext>
    <suso:authFields>
      <suso:authField><suso:name>ACTVT</suso:name><suso:description>Activity</suso:description><suso:activityField>true</suso:activityField><suso:searchHelp></suso:searchHelp><suso:disable>false</suso:disable></suso:authField>
      <suso:authField><suso:name>OBJECT</suso:name><suso:description>Object</suso:description><suso:activityField>false</suso:activityField><suso:searchHelp></suso:searchHelp><suso:disable>false</suso:disable></suso:authField>
    </suso:authFields>
    <suso:activities/><suso:activitiesExtensions/><suso:sia2References/><suso:sapnewRel/><suso:searchHelps/>
  </suso:content>
</suso:suso>
`;

function authorizationObjectResponse(xml: string) {
  return authObjectSchema.parse(xml);
}

const discoveredCollectionUri = '/sap/bc/adt/discovered/authobjects';

function readResult(xml: string, name = 'ztest_auth') {
  return {
    response: authorizationObjectResponse(xml),
    collectionUri: discoveredCollectionUri,
    objectUri: `${discoveredCollectionUri}/${name}`,
  };
}

function usingService(
  get: (name: string) => Promise<ReturnType<typeof readResult>>,
) {
  return {
    client: { services: { authorizationObjects: { get } } },
  } as unknown as AdkContext;
}

describe('authorization object registration', () => {
  it('registers SUSO without inventing a static public endpoint', () => {
    expect(getKindForType('SUSO/B')).toBe('AuthorizationObject');
    expect(resolveType('SUSO/B')?.constructor).toBe(AdkAuthorizationObject);
    expect(getObjectUri('SUSO', '/FIX/ZTEST_AUTH')).toBeUndefined();
  });
});

describe('authorization object load', () => {
  it('loads stable metadata and nested repository field evidence only', async () => {
    const get = vi.fn(async (_name: string) =>
      readResult(authorizationObjectXml),
    );
    const object = new AdkAuthorizationObject(usingService(get), 'ZTEST_AUTH');

    expect(() => object.objectUri).toThrow('discovery-dependent');
    const result = await object.load();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('ZTEST_AUTH');
    expect(object.objectUri).toBe(
      '/sap/bc/adt/discovered/authobjects/ztest_auth',
    );
    expect(result.dataSync).toMatchObject({
      name: 'ZTEST_AUTH',
      type: 'SUSO/B',
      description: 'Test authorization object',
      language: 'EN',
      masterLanguage: 'EN',
      responsible: 'TESTER',
      masterSystem: 'TST',
      packageRef: { name: 'ZTEST_PACKAGE' },
      authClass: 'ZCLS',
      abapLanguageVersion: 'standard',
      fields: ['ACTVT', 'OBJECT'],
    });
    expect(result.dataSync).not.toHaveProperty('fblock');
    expect(result.dataSync).not.toHaveProperty('conversion');
    expect(result.metadataSnapshot()).not.toHaveProperty('content');
  });

  it('keeps undefined optional metadata and serializer-only fields absent', async () => {
    const xml = authorizationObjectXml
      .replace(' adtcore:description="Test authorization object"', '')
      .replace(' adtcore:responsible="TESTER"', '')
      .replace(' adtcore:masterSystem="TST"', '');
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkAuthorizationObject(usingService(get), 'ZTEST_AUTH');

    await object.load();

    expect(object.dataSync).not.toHaveProperty('description');
    expect(object.dataSync).not.toHaveProperty('responsible');
    expect(object.dataSync).not.toHaveProperty('masterSystem');
    expect(object.dataSync).not.toHaveProperty('fblock');
    expect(object.dataSync).not.toHaveProperty('conversion');
  });

  it.each([
    'lock',
    'unlock',
    'save',
    'saveMainSource',
    'setSource',
    'activate',
  ] as const)(
    'rejects inherited write operation %s without HTTP dispatch',
    async (operation) => {
      const get = vi.fn(async () => readResult(authorizationObjectXml));
      const fetch = vi.fn();
      const lock = vi.fn();
      const unlock = vi.fn();
      const baseContext = usingService(get);
      const context = {
        ...baseContext,
        client: { ...baseContext.client, fetch },
        lockService: { lock, unlock },
      } as unknown as AdkContext;
      const object = new AdkAuthorizationObject(context, 'ZTEST_AUTH');
      await object.load();

      const call = () => {
        switch (operation) {
          case 'saveMainSource':
            return object.saveMainSource('payload');
          case 'setSource':
            return object.setSource('/source/main', 'payload');
          case 'lock':
            return object.lock();
          case 'unlock':
            return object.unlock();
          case 'save':
            return object.save();
          case 'activate':
            return object.activate();
        }
      };

      await expect(call()).rejects.toThrow('read-only');
      expect(fetch).not.toHaveBeenCalled();
      expect(lock).not.toHaveBeenCalled();
      expect(unlock).not.toHaveBeenCalled();
    },
  );

  it('does not include read-only discovery objects in bulk activation', async () => {
    const get = vi.fn(async () => readResult(authorizationObjectXml));
    const fetch = vi.fn();
    const baseContext = usingService(get);
    const context = {
      ...baseContext,
      client: { ...baseContext.client, fetch },
    } as unknown as AdkContext;
    const object = await new AdkAuthorizationObject(
      context,
      'ZTEST_AUTH',
    ).load();
    const set = new AdkObjectSet(context);
    set.add(object);

    const result = await set.activateAll();

    expect(result).toMatchObject({ success: 0, failed: 1 });
    expect(result.messages[0]).toMatch(/read-only/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects mismatched object identity before loading data', async () => {
    const xml = authorizationObjectXml.replace('ZTEST_AUTH', 'ZOTHER_AUTH');
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkAuthorizationObject(usingService(get), 'ZTEST_AUTH');

    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
    expect(() => object.objectUri).toThrow('discovery-dependent');
  });

  it('fails closed when language evidence is absent', async () => {
    const xml = authorizationObjectXml.replace(
      ' adtcore:masterLanguage="EN"',
      '',
    );
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkAuthorizationObject(usingService(get), 'ZTEST_AUTH');

    await expect(object.load()).rejects.toThrow('incomplete');
    expect(object.isLoaded).toBe(false);
  });

  it('propagates a GET failure unchanged', async () => {
    const missing = Object.assign(new Error('Not found'), { status: 404 });
    const get = vi.fn(async () => {
      throw missing;
    });
    const object = new AdkAuthorizationObject(
      usingService(get as never),
      'ZTEST_AUTH',
    );

    await expect(object.load()).rejects.toBe(missing);
    expect(object.isLoaded).toBe(false);
  });
});
