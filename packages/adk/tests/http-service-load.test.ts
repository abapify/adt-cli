import { describe, expect, it, vi } from 'vitest';
import { httpServiceContentData as httpServiceSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import { AdkObjectSet } from '../src/base/object-set';
import {
  getKindForType,
  getObjectUri,
  resolveType,
} from '../src/base/registry';
import { AdkIcfService } from '../src/objects/repository/sicf';

const objectName = 'ZTEST_SICF000000000000000000';
const httpServiceXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Minimal official-schema-derived test evidence; not a live SAP capture. -->
<http:abap xmlns:http="http://www.sap.com/uc_object_type_group/http/abapxml"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="${objectName}"
  adtcore:type="HTTP"
  adtcore:description="ADT fallback description"
  adtcore:language="EN"
  adtcore:masterLanguage="EN"
  adtcore:responsible="TESTER"
  adtcore:masterSystem="TST"
  http:handler_servicehandler="ZCL_TEST_HANDLER"
  http:handler_serviceorder="7"
  http:header_parent="PARENTGUID"
  http:header_canonicalurl="/sap/bc/ztest"
  http:header_icf_name="ZTEST"
  http:header_icfparguid="PARENTGUID"
  http:text_lang="E"
  http:text_shorttext="Test HTTP service">
  <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
</http:abap>
`;

function httpServiceResponse(xml: string) {
  return httpServiceSchema.parse(xml);
}

const discoveredCollectionUri = '/sap/bc/adt/ucon/httpservices';

function readResult(xml: string, name = objectName.toLowerCase()) {
  return {
    response: httpServiceResponse(xml),
    collectionUri: discoveredCollectionUri,
    objectUri: `${discoveredCollectionUri}/${name}`,
  };
}

function usingService(
  get: (name: string) => Promise<ReturnType<typeof readResult>>,
) {
  return {
    client: { services: { httpServices: { get } } },
  } as unknown as AdkContext;
}

describe('HTTP service registration', () => {
  it('registers HTTP and direct SICF without inventing a static public endpoint', () => {
    expect(getKindForType('HTTP')).toBe('IcfService');
    expect(getKindForType('SICF')).toBe('IcfService');
    expect(resolveType('HTTP')?.constructor).toBe(AdkIcfService);
    expect(resolveType('SICF')?.constructor).toBe(AdkIcfService);
    expect(getObjectUri('SICF', objectName)).toBeUndefined();
  });
});

describe('HTTP service load', () => {
  it('loads stable evidence-bounded metadata only', async () => {
    const get = vi.fn(async (_name: string) => readResult(httpServiceXml));
    const object = new AdkIcfService(usingService(get), objectName);

    expect(() => object.objectUri).toThrow('discovery-dependent');
    const result = await object.load();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(objectName);
    expect(object.objectUri).toBe(
      '/sap/bc/adt/ucon/httpservices/ztest_sicf000000000000000000',
    );
    expect(result.dataSync).toMatchObject({
      name: objectName,
      type: 'HTTP',
      description: 'Test HTTP service',
      language: 'E',
      masterLanguage: 'EN',
      responsible: 'TESTER',
      masterSystem: 'TST',
      packageRef: { name: 'ZTEST_PACKAGE' },
      icfName: 'ZTEST',
      icfParentGuid: 'PARENTGUID',
      parent: 'PARENTGUID',
      url: '/sap/bc/ztest',
      handlerClass: 'ZCL_TEST_HANDLER',
      handlerOrder: '7',
      handlers: [{ handler: 'ZCL_TEST_HANDLER', order: '7' }],
    });
    expect(result.dataSync).not.toHaveProperty('auth');
    expect(result.dataSync).not.toHaveProperty('otrTexts');
    expect(result.dataSync).not.toHaveProperty('otrUses');
    expect(result.metadataSnapshot()).not.toHaveProperty(
      'handler_servicehandler',
    );
  });

  it('uses evidenced AdtMainObject fallback text and keeps optional metadata absent', async () => {
    const xml = httpServiceXml
      .replace(' http:text_lang="E"', '')
      .replace(' http:text_shorttext="Test HTTP service"', '')
      .replace(' adtcore:responsible="TESTER"', '')
      .replace(' adtcore:masterSystem="TST"', '')
      .replace(' adtcore:masterLanguage="EN"', '')
      .replace(' http:header_icfparguid="PARENTGUID"', '');
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkIcfService(usingService(get), objectName);

    await object.load();

    expect(object.dataSync.description).toBe('ADT fallback description');
    expect(object.dataSync.language).toBe('EN');
    expect(object.dataSync).not.toHaveProperty('responsible');
    expect(object.dataSync).not.toHaveProperty('masterSystem');
    expect(object.dataSync).not.toHaveProperty('masterLanguage');
    expect(object.dataSync).not.toHaveProperty('icfParentGuid');
    expect(object.dataSync).not.toHaveProperty('auth');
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
      const get = vi.fn(async () => readResult(httpServiceXml));
      const fetch = vi.fn();
      const lock = vi.fn();
      const unlock = vi.fn();
      const baseContext = usingService(get);
      const context = {
        ...baseContext,
        client: { ...baseContext.client, fetch },
        lockService: { lock, unlock },
      } as unknown as AdkContext;
      const object = new AdkIcfService(context, objectName);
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
    const get = vi.fn(async () => readResult(httpServiceXml));
    const fetch = vi.fn();
    const baseContext = usingService(get);
    const context = {
      ...baseContext,
      client: { ...baseContext.client, fetch },
    } as unknown as AdkContext;
    const object = await new AdkIcfService(context, objectName).load();
    const set = new AdkObjectSet(context);
    set.add(object);

    const result = await set.activateAll();

    expect(result).toMatchObject({ success: 0, failed: 1 });
    expect(result.messages[0]).toMatch(/read-only/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects mismatched object identity before loading data', async () => {
    const xml = httpServiceXml.replace(objectName, 'ZOTHER0000000000000000000');
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkIcfService(usingService(get), objectName);

    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
    expect(() => object.objectUri).toThrow('discovery-dependent');
  });

  const paddedIcfKey = 'ZMY_ICF_SVC    005056AABBCCDDEEFF0011223';

  function paddedHttpServiceXml(options: {
    adtName: string;
    icfName?: string;
    icfParentGuid?: string | undefined;
  }): string {
    const icfName = options.icfName ?? 'ZMY_ICF_SVC';
    // An explicitly absent parent GUID omits the attribute entirely so the
    // unpadded-response corroboration path runs without GUID evidence; an
    // unspecified GUID keeps the canonical fixture evidence.
    const guidAttribute =
      'icfParentGuid' in options && options.icfParentGuid === undefined
        ? ''
        : `http:header_icfparguid="${
            options.icfParentGuid ?? '005056AABBCCDDEEFF0011223'
          }"\n  `;
    return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Minimal official-schema-derived test evidence; not a live SAP capture. -->
<http:abap xmlns:http="http://www.sap.com/uc_object_type_group/http/abapxml"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="${options.adtName}"
  adtcore:type="HTTP"
  adtcore:description="Padded key HTTP service"
  adtcore:language="EN"
  adtcore:masterLanguage="EN"
  http:handler_servicehandler="ZCL_TEST_HANDLER"
  http:handler_serviceorder="7"
  http:header_parent="005056AABBCCDDEEFF0011223"
  http:header_canonicalurl="/sap/bc/zmy_icf_svc"
  http:header_icf_name="${icfName}"
  ${guidAttribute}http:text_lang="E"
  http:text_shorttext="Padded key HTTP service">
  <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
</http:abap>
`;
  }

  it('accepts a 40-char space-padded CTS key returned as the exact response name', async () => {
    const get = vi.fn(async (name: string) =>
      readResult(paddedHttpServiceXml({ adtName: name }), name.toLowerCase()),
    );
    const object = new AdkIcfService(usingService(get), paddedIcfKey);

    const result = await object.load();

    expect(get).toHaveBeenCalledWith(paddedIcfKey);
    expect(result.dataSync).toMatchObject({
      name: paddedIcfKey,
      type: 'HTTP',
      icfName: 'ZMY_ICF_SVC',
      icfParentGuid: '005056AABBCCDDEEFF0011223',
    });
  });

  it('accepts a padded CTS key when the unpadded response name is corroborated by ICF evidence', async () => {
    const get = vi.fn(async () =>
      readResult(
        paddedHttpServiceXml({ adtName: 'ZMY_ICF_SVC' }),
        paddedIcfKey.toLowerCase(),
      ),
    );
    const object = new AdkIcfService(usingService(get), paddedIcfKey);

    const result = await object.load();

    expect(result.dataSync).toMatchObject({
      name: paddedIcfKey,
      icfName: 'ZMY_ICF_SVC',
      icfParentGuid: '005056AABBCCDDEEFF0011223',
    });
  });

  it('rejects an unpadded response name whose ICF evidence contradicts the padded key', async () => {
    const get = vi.fn(async () =>
      readResult(
        paddedHttpServiceXml({
          adtName: 'ZMY_ICF_SVC',
          icfName: 'ZOTHER_NAME',
        }),
      ),
    );
    const object = new AdkIcfService(usingService(get), paddedIcfKey);

    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
  });

  it('accepts a padded key whose present ICF name agrees while the parent GUID is absent', async () => {
    const get = vi.fn(async (name: string) =>
      readResult(
        paddedHttpServiceXml({ adtName: name, icfParentGuid: undefined }),
        name.toLowerCase(),
      ),
    );
    const object = new AdkIcfService(usingService(get), paddedIcfKey);

    const result = await object.load();

    expect(result.dataSync).toMatchObject({
      name: paddedIcfKey,
      icfName: 'ZMY_ICF_SVC',
    });
  });

  it.each([
    {
      label: 'an over-long ICF name crossing the 15/25 field boundary',
      icfName: 'ZVERYLONGSERVICENAME',
      icfParentGuid: '005056AABBCCDDEEFF00',
    },
    {
      label: 'a short parent GUID that is not 25 characters',
      icfName: 'ZBORDERLINEICF',
      icfParentGuid: '005056AABBCCDDEEFF001122',
    },
  ] as const)(
    'rejects $label on a shifted 15+25 key reconstruction',
    async ({ icfName, icfParentGuid }) => {
      const shiftedKey = `${icfName.padEnd(15, ' ')}${icfParentGuid}`;
      const get = vi.fn(async () =>
        readResult(
          paddedHttpServiceXml({ adtName: icfName, icfName, icfParentGuid }),
        ),
      );
      const object = new AdkIcfService(usingService(get), shiftedKey);

      await expect(object.load()).rejects.toThrow('mismatched metadata');
      expect(object.isLoaded).toBe(false);
    },
  );

  it.each([
    {
      label: 'a contradicting header_icf_name',
      icfName: 'ZOTHER_NAME',
      icfParentGuid: '005056AABBCCDDEEFF0011223',
    },
    {
      label: 'a contradicting header_icfparguid',
      icfName: 'ZMY_ICF_SVC',
      icfParentGuid: 'FFFFFFFFFFFFFFFFFFFFFFFFF',
    },
  ] as const)(
    'rejects an exact padded adtcore:name carrying $label',
    async ({ icfName, icfParentGuid }) => {
      const get = vi.fn(async () =>
        readResult(
          paddedHttpServiceXml({
            adtName: paddedIcfKey,
            icfName,
            icfParentGuid,
          }),
        ),
      );
      const object = new AdkIcfService(usingService(get), paddedIcfKey);

      await expect(object.load()).rejects.toThrow('mismatched metadata');
      expect(object.isLoaded).toBe(false);
    },
  );

  it.each([
    ['service name', ' http:header_icf_name="ZTEST"'],
    ['parent', ' http:header_parent="PARENTGUID"'],
    ['canonical URL', ' http:header_canonicalurl="/sap/bc/ztest"'],
    ['handler', ' http:handler_servicehandler="ZCL_TEST_HANDLER"'],
    ['handler order', ' http:handler_serviceorder="7"'],
    ['text language and core language', ' http:text_lang="E"'],
    [
      'description and core fallback',
      ' http:text_shorttext="Test HTTP service"',
    ],
  ])(
    'fails closed when essential %s evidence is absent',
    async (_label, attribute) => {
      let xml = httpServiceXml.replace(attribute, '');
      if (attribute === ' http:text_lang="E"') {
        xml = xml.replace(' adtcore:language="EN"', '');
      }
      if (attribute === ' http:text_shorttext="Test HTTP service"') {
        xml = xml.replace(
          ' adtcore:description="ADT fallback description"',
          '',
        );
      }
      const get = vi.fn(async () => readResult(xml));
      const object = new AdkIcfService(usingService(get), objectName);

      await expect(object.load()).rejects.toThrow('incomplete');
      expect(object.isLoaded).toBe(false);
    },
  );

  it('propagates a GET failure unchanged', async () => {
    const missing = Object.assign(new Error('Not found'), { status: 404 });
    const get = vi.fn(async () => {
      throw missing;
    });
    const object = new AdkIcfService(usingService(get as never), objectName);

    await expect(object.load()).rejects.toBe(missing);
    expect(object.isLoaded).toBe(false);
  });
});
