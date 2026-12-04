import { describe, expect, it, vi } from 'vitest';
import { setgetparameters as setgetparametersSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import {
  getKindForType,
  getObjectUri,
  resolveType,
} from '../src/base/registry';
import { AdkSetGetParameter } from '../src/objects/repository/para';

const parameterXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Minimal official-schema-derived test evidence; not a live SAP capture. -->
<par:setGetParameter xmlns:par="http://www.sap.com/adt/setgetparameters"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="ZTEST_PARAM"
  adtcore:type="PARA/R"
  adtcore:description="Test parameter"
  adtcore:language="EN"
  adtcore:masterLanguage="EN"
  adtcore:responsible="TESTER"
  adtcore:masterSystem="TST">
  <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
  <par:userValue par:value="user-state" par:isVisible="true" par:isEditable="false"/>
  <par:currentValue par:value="current-state" par:isVisible="true" par:isEditable="false"/>
</par:setGetParameter>
`;

function parameterResponse(xml: string) {
  return setgetparametersSchema.parse(xml);
}

const discoveredCollectionUri = '/sap/bc/adt/discovered/parameters';

function readResult(xml: string, name = 'ztest_param') {
  return {
    response: parameterResponse(xml),
    collectionUri: discoveredCollectionUri,
    objectUri: `${discoveredCollectionUri}/${name}`,
  };
}

function usingService(
  get: (name: string) => Promise<ReturnType<typeof readResult>>,
) {
  return {
    client: { services: { setGetParameters: { get } } },
  } as unknown as AdkContext;
}

describe('SET/GET parameter registration', () => {
  it('registers PARA without inventing a static public endpoint', () => {
    expect(getKindForType('PARA/R')).toBe('SetGetParameter');
    expect(resolveType('PARA/R')?.constructor).toBe(AdkSetGetParameter);
    expect(getObjectUri('PARA', '/FIX/TEST_PARAM')).toBeUndefined();
  });
});

describe('SET/GET parameter load', () => {
  it('loads stable metadata and strips user/session response state', async () => {
    const xml = parameterXml;
    const get = vi.fn(async (_name: string) => readResult(xml));
    const object = new AdkSetGetParameter(usingService(get), 'ZTEST_PARAM');

    expect(() => object.objectUri).toThrow('discovery-dependent');
    const result = await object.load();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('ZTEST_PARAM');
    expect(object.objectUri).toBe(
      '/sap/bc/adt/discovered/parameters/ztest_param',
    );
    expect(result.dataSync).toMatchObject({
      name: 'ZTEST_PARAM',
      type: 'PARA/R',
      description: 'Test parameter',
      language: 'EN',
      masterLanguage: 'EN',
      responsible: 'TESTER',
      masterSystem: 'TST',
      packageRef: { name: 'ZTEST_PACKAGE' },
    });
    expect(result.dataSync).not.toHaveProperty('userValue');
    expect(result.dataSync).not.toHaveProperty('currentValue');
    expect(result.metadataSnapshot()).not.toHaveProperty('userValue');
    expect(result.metadataSnapshot()).not.toHaveProperty('currentValue');
  });

  it('accepts a valid response without optional description', async () => {
    const xml = parameterXml.replace(
      ' adtcore:description="Test parameter"',
      '',
    );
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkSetGetParameter(usingService(get), 'ZTEST_PARAM');

    await object.load();

    expect(object.dataSync.description).toBeUndefined();
    expect(object.dataSync.name).toBe('ZTEST_PARAM');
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
      const get = vi.fn(async () => readResult(parameterXml));
      const object = new AdkSetGetParameter(usingService(get), 'ZTEST_PARAM');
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
    },
  );

  it('rejects mismatched object identity before loading data', async () => {
    const xml = parameterXml.replace('ZTEST_PARAM', 'ZOTHER_PARAM');
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkSetGetParameter(usingService(get), 'ZTEST_PARAM');

    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
    expect(() => object.objectUri).toThrow('discovery-dependent');
  });

  it('fails closed when AFF-mandatory original language evidence is absent', async () => {
    const xml = parameterXml.replace(' adtcore:masterLanguage="EN"', '');
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkSetGetParameter(usingService(get), 'ZTEST_PARAM');

    await expect(object.load()).rejects.toThrow('incomplete');
    expect(object.isLoaded).toBe(false);
  });

  it('propagates a GET failure unchanged', async () => {
    const missing = Object.assign(new Error('Not found'), { status: 404 });
    const get = vi.fn(async () => {
      throw missing;
    });
    const object = new AdkSetGetParameter(
      usingService(get as never),
      'ZTEST_PARAM',
    );

    await expect(object.load()).rejects.toBe(missing);
    expect(object.isLoaded).toBe(false);
  });
});
