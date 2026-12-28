import { describe, expect, it, vi } from 'vitest';
import { authDefault as authDefaultSchema } from '@abapify/adt-schemas';
import type { AdkContext } from '../src/base/context';
import { AdkObjectSet } from '../src/base/object-set';
import {
  getKindForType,
  getObjectUri,
  resolveType,
} from '../src/base/registry';
import { AdkAuthorizationDefault } from '../src/objects/repository/sush';

/**
 * Classic CTS `R3TR SUSH` keys pad the service name to 30 characters with
 * internal ASCII spaces before the two-character type suffix.
 */
const paddedAuthDefaultName = 'ZFM_DEMO_AUTH                 RF';

const authorizationDefaultXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Minimal official-schema-derived test evidence; not a live SAP capture. -->
<sush:sush xmlns:sush="http://www.sap.com/iam/sush"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="ZFM_DEMO_AUTH                 RF"
  adtcore:type="SUSH"
  adtcore:description="Test authorization default"
  adtcore:language="EN"
  adtcore:masterLanguage="EN"
  adtcore:responsible="TESTER"
  adtcore:masterSystem="TST">
  <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
  <sush:content>
    <sush:name>ZFM_DEMO_AUTH</sush:name>
    <sush:type>RF</sush:type>
    <sush:programID></sush:programID>
    <sush:objectType></sush:objectType>
    <sush:serviceType></sush:serviceType>
    <sush:service></sush:service>
    <sush:maintenanceMode>manual</sush:maintenanceMode>
    <sush:abapLanguageVersion>standard</sush:abapLanguageVersion>
    <sush:displayName>Demo authorization default</sush:displayName>
    <sush:noDefaults></sush:noDefaults>
    <sush:authObjects>
      <sush:authObject>
        <sush:objectName>S_DEMO_A</sush:objectName>
        <sush:objectText>Demo authorization object</sush:objectText>
        <sush:checkIndicator>X</sush:checkIndicator>
        <sush:proposalStatus></sush:proposalStatus>
        <sush:package></sush:package>
        <sush:component></sush:component>
        <sush:checkFlag>X</sush:checkFlag>
        <sush:maintenanceStatus>defaultWithValues</sush:maintenanceStatus>
        <sush:authFields>
          <sush:authField>
            <sush:fieldName>ACTVT</sush:fieldName>
            <sush:fieldValueString></sush:fieldValueString>
            <sush:disable>false</sush:disable>
            <sush:variable></sush:variable>
            <sush:authDefaultValues>
              <sush:authDefaultValue>
                <sush:fieldName>ACTVT</sush:fieldName>
                <sush:low>01</sush:low>
                <sush:high></sush:high>
              </sush:authDefaultValue>
              <sush:authDefaultValue>
                <sush:fieldName>ACTVT</sush:fieldName>
                <sush:low>02</sush:low>
                <sush:high></sush:high>
              </sush:authDefaultValue>
            </sush:authDefaultValues>
          </sush:authField>
          <sush:authField>
            <sush:fieldName>DEMOFLD</sush:fieldName>
            <sush:fieldValueString></sush:fieldValueString>
            <sush:disable>false</sush:disable>
            <sush:variable></sush:variable>
            <sush:authDefaultValues/>
          </sush:authField>
        </sush:authFields>
      </sush:authObject>
    </sush:authObjects>
  </sush:content>
</sush:sush>
`;

function authorizationDefaultResponse(xml: string) {
  return authDefaultSchema.parse(xml);
}

function usingService(
  get: (name: string) => Promise<{
    response: unknown;
    collectionUri: string;
    objectUri: string;
  }>,
) {
  return {
    client: { services: { authorizationDefaults: { get } } },
  } as unknown as AdkContext;
}

describe('authorization default registration', () => {
  it('registers SUSH without inventing a static public endpoint', () => {
    expect(getKindForType('SUSH')).toBe('AuthorizationDefault');
    expect(getKindForType('SUSH/RF')).toBe('AuthorizationDefault');
    expect(resolveType('SUSH')?.constructor).toBe(AdkAuthorizationDefault);
    expect(
      getObjectUri('SUSH', '/sap/bc/adt/discovered/sush/demo'),
    ).toBeUndefined();
  });
});

describe('authorization default load', () => {
  function readResult(
    xml = authorizationDefaultXml,
    name = paddedAuthDefaultName,
  ) {
    const collectionUri = '/sap/bc/adt/discovered/sush';
    return {
      response: authorizationDefaultResponse(xml),
      collectionUri,
      objectUri: `${collectionUri}/${encodeURIComponent(name.toLowerCase())}`,
    };
  }

  it('keeps internal ASCII spaces in the padded CTS object name', async () => {
    const get = vi.fn(async (name: string) => {
      expect(name).toBe(paddedAuthDefaultName);
      return readResult();
    });
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    expect(() => object.objectUri).toThrow('discovery-dependent');
    const result = await object.load();

    expect(get).toHaveBeenCalledTimes(1);
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/sush/zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf',
    );
    expect(result.dataSync).toMatchObject({
      name: paddedAuthDefaultName,
      type: 'SUSH',
      displayName: 'Demo authorization default',
      abapLanguageVersion: 'standard',
      packageRef: { name: 'ZTEST_PACKAGE' },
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
        {
          name: 'ZFM_DEMO_AUTH',
          type: 'RF',
          object: 'S_DEMO_A',
          field: 'ACTVT',
          low: '02',
        },
      ],
    });
    expect(result.dataSync).not.toHaveProperty('service');
    expect(result.dataSync).not.toHaveProperty('serviceType');
  });

  it('honors each authDefaultValue fieldName over the enclosing authField name', async () => {
    // SAP's sush schema names every default value with its own
    // sush:fieldName; a row whose value names a different field than the
    // enclosing authField must carry the value's field, because USOBT field
    // identity follows the value evidence, not the enclosing grouping.
    const differingXml = authorizationDefaultXml.replace(
      '<sush:authDefaultValues/>',
      '<sush:authDefaultValues><sush:authDefaultValue><sush:fieldName>ACTVT</sush:fieldName><sush:low>70</sush:low><sush:high></sush:high></sush:authDefaultValue></sush:authDefaultValues>',
    );
    const get = vi.fn(async () => readResult(differingXml));
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    const result = await object.load();

    expect(result.dataSync.usobt).toEqual([
      {
        name: 'ZFM_DEMO_AUTH',
        type: 'RF',
        object: 'S_DEMO_A',
        field: 'ACTVT',
        low: '01',
      },
      {
        name: 'ZFM_DEMO_AUTH',
        type: 'RF',
        object: 'S_DEMO_A',
        field: 'ACTVT',
        low: '02',
      },
      {
        name: 'ZFM_DEMO_AUTH',
        type: 'RF',
        object: 'S_DEMO_A',
        // Hosted by the DEMOFLD authField, but the value's own fieldName
        // evidence wins over the enclosing authField name.
        field: 'ACTVT',
        low: '70',
      },
    ]);
  });

  it('falls back to the enclosing authField fieldName when a default value carries none', async () => {
    const fallbackXml = authorizationDefaultXml.replace(
      '<sush:authDefaultValues/>',
      '<sush:authDefaultValues><sush:authDefaultValue><sush:fieldName></sush:fieldName><sush:low>70</sush:low><sush:high></sush:high></sush:authDefaultValue></sush:authDefaultValues>',
    );
    const get = vi.fn(async () => readResult(fallbackXml));
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    const result = await object.load();

    expect(result.dataSync.usobt).toEqual([
      {
        name: 'ZFM_DEMO_AUTH',
        type: 'RF',
        object: 'S_DEMO_A',
        field: 'ACTVT',
        low: '01',
      },
      {
        name: 'ZFM_DEMO_AUTH',
        type: 'RF',
        object: 'S_DEMO_A',
        field: 'ACTVT',
        low: '02',
      },
      {
        name: 'ZFM_DEMO_AUTH',
        type: 'RF',
        object: 'S_DEMO_A',
        field: 'DEMOFLD',
        low: '70',
      },
    ]);
  });

  it('loads a namespaced classic key with evidenced USOB service identity', async () => {
    // Namespaced service names keep the 30+2 CTS key shape: the
    // `/DEMO/...` name is padded to 30 with internal spaces before RF.
    const namespacedName = `${'/DEMO/ZFM_AUTH'.padEnd(30)}RF`;
    const namespacedXml = authorizationDefaultXml
      .replace(/adtcore:name="[^"]*"/, `adtcore:name="${namespacedName}"`)
      .replace(
        '<sush:name>ZFM_DEMO_AUTH</sush:name>',
        '<sush:name>/DEMO/ZFM_AUTH</sush:name>',
      )
      .replace(/ZFM_DEMO_AUTH/g, 'ZFM_AUTH')
      .replaceAll('zfm_demo_auth', 'zfm_auth');
    const get = vi.fn(async (name: string) => {
      expect(name).toBe(namespacedName);
      return {
        response: authorizationDefaultResponse(namespacedXml),
        collectionUri: '/sap/bc/adt/discovered/sush',
        objectUri: `/sap/bc/adt/discovered/sush/${encodeURIComponent(
          name.toLowerCase(),
        )}`,
      };
    });
    const object = new AdkAuthorizationDefault(
      usingService(get),
      namespacedName,
    );

    const result = await object.load();

    expect(get).toHaveBeenCalledTimes(1);
    expect(result.objectUri).toBe(
      `/sap/bc/adt/discovered/sush/${encodeURIComponent(
        namespacedName.toLowerCase(),
      )}`,
    );
    expect(result.dataSync).toMatchObject({
      name: namespacedName,
      type: 'SUSH',
      displayName: 'Demo authorization default',
      packageRef: { name: 'ZTEST_PACKAGE' },
      usobx: [
        {
          name: '/DEMO/ZFM_AUTH',
          type: 'RF',
          object: 'S_DEMO_A',
          okFlag: 'X',
        },
      ],
    });
  });

  it('loads a 32-character hash key with evidenced USOBHASH service identity', async () => {
    const hashName = '00112233445566778899AABBCCDDEEHT';
    const hashXml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- Minimal official-schema-derived test evidence; not a live SAP capture. -->
<sush:sush xmlns:sush="http://www.sap.com/iam/sush"
  xmlns:adtcore="http://www.sap.com/adt/core"
  adtcore:name="00112233445566778899AABBCCDDEEHT"
  adtcore:type="SUSH"
  adtcore:language="EN"
  adtcore:masterLanguage="EN">
  <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
  <sush:content>
    <sush:name></sush:name>
    <sush:type></sush:type>
    <sush:programID></sush:programID>
    <sush:objectType></sush:objectType>
    <sush:serviceType>TR</sush:serviceType>
    <sush:service>ZDEMO_SERVICE</sush:service>
    <sush:maintenanceMode>manual</sush:maintenanceMode>
    <sush:abapLanguageVersion></sush:abapLanguageVersion>
    <sush:noDefaults></sush:noDefaults>
    <sush:authObjects>
      <sush:authObject>
        <sush:objectName>S_DEMO_A</sush:objectName>
        <sush:objectText>Demo authorization object</sush:objectText>
        <sush:checkIndicator>X</sush:checkIndicator>
        <sush:proposalStatus></sush:proposalStatus>
        <sush:package></sush:package>
        <sush:component></sush:component>
        <sush:checkFlag>X</sush:checkFlag>
        <sush:maintenanceStatus>defaultWithValues</sush:maintenanceStatus>
        <sush:authFields>
          <sush:authField>
            <sush:fieldName>ACTVT</sush:fieldName>
            <sush:fieldValueString></sush:fieldValueString>
            <sush:disable>false</sush:disable>
            <sush:variable></sush:variable>
            <sush:authDefaultValues>
              <sush:authDefaultValue>
                <sush:fieldName>ACTVT</sush:fieldName>
                <sush:low>01</sush:low>
                <sush:high></sush:high>
              </sush:authDefaultValue>
            </sush:authDefaultValues>
          </sush:authField>
        </sush:authFields>
      </sush:authObject>
    </sush:authObjects>
  </sush:content>
</sush:sush>
`;
    const get = vi.fn(async (name: string) => {
      expect(name).toBe(hashName);
      return readResult(hashXml, hashName);
    });
    const object = new AdkAuthorizationDefault(usingService(get), hashName);

    const result = await object.load();

    expect(result.dataSync).toMatchObject({
      name: hashName,
      type: 'SUSH',
      service: 'ZDEMO_SERVICE',
      serviceType: 'TR',
      usobx: [{ object: 'S_DEMO_A', okFlag: 'X' }],
      usobt: [{ object: 'S_DEMO_A', field: 'ACTVT', low: '01' }],
    });
    expect(result.dataSync).not.toHaveProperty('displayName');
    expect(result.dataSync.usobx?.[0]).not.toHaveProperty('name');
    expect(result.dataSync.usobt?.[0]).not.toHaveProperty('name');
  });

  it('accepts an unpadded adtcore:name proven by reconstructed 30+2 content parts', async () => {
    const unpaddedXml = authorizationDefaultXml.replace(
      'adtcore:name="ZFM_DEMO_AUTH                 RF"',
      'adtcore:name="ZFM_DEMO_AUTH"',
    );
    const get = vi.fn(async (name: string) => {
      expect(name).toBe(paddedAuthDefaultName);
      return readResult(unpaddedXml);
    });
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    const result = await object.load();

    expect(result.dataSync.name).toBe(paddedAuthDefaultName);
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/sush/zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf',
    );
  });

  it('rejects contradictory content service identity for a non-hash key', async () => {
    const contradictoryXml = authorizationDefaultXml
      .replace(
        '<sush:name>ZFM_DEMO_AUTH</sush:name>',
        '<sush:name>ZOTHER_AUTH</sush:name>',
      )
      .replace('<sush:type>RF</sush:type>', '<sush:type>XX</sush:type>');
    const get = vi.fn(async () => readResult(contradictoryXml));
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
  });

  it('rejects a contradicting content name even when the content type part is absent', async () => {
    // A half-evidenced response must not pass on the exact adtcore:name
    // alone: the present content name would otherwise flow into the
    // USOBX/USOBT rows as a foreign service identity while the key matches.
    const halfEvidencedXml = authorizationDefaultXml
      .replace(
        '<sush:name>ZFM_DEMO_AUTH</sush:name>',
        '<sush:name>ZOTHER_AUTH</sush:name>',
      )
      .replace('<sush:type>RF</sush:type>', '<sush:type></sush:type>');
    const get = vi.fn(async () => readResult(halfEvidencedXml));
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
  });

  it('falls back to the adtcore abapLanguageVersion attribute when content evidence is blank', async () => {
    const fallbackXml = authorizationDefaultXml
      .replace(
        '<sush:abapLanguageVersion>standard</sush:abapLanguageVersion>',
        '<sush:abapLanguageVersion></sush:abapLanguageVersion>',
      )
      .replace(
        'adtcore:masterSystem="TST"',
        'adtcore:masterSystem="TST" adtcore:abapLanguageVersion="keyUser"',
      );
    const get = vi.fn(async () => readResult(fallbackXml));
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    const result = await object.load();

    expect(result.dataSync.abapLanguageVersion).toBe('keyUser');
  });

  it('rejects inherited write operations without HTTP dispatch', async () => {
    const get = vi.fn(async () => readResult());
    const baseContext = usingService(get);
    const fetch = vi.fn();
    const lock = vi.fn();
    const unlock = vi.fn();
    const context = {
      ...baseContext,
      client: { ...baseContext.client, fetch },
      lockService: { lock, unlock },
    } as unknown as AdkContext;
    const object = new AdkAuthorizationDefault(context, paddedAuthDefaultName);
    await object.load();

    await expect(object.lock()).rejects.toThrow('read-only');
    await expect(object.unlock()).rejects.toThrow('read-only');
    await expect(object.save()).rejects.toThrow('read-only');
    await expect(object.activate()).rejects.toThrow('read-only');
    await expect(object.saveMainSource('payload')).rejects.toThrow('read-only');
    await expect(object.setSource('/source/main', 'payload')).rejects.toThrow(
      'read-only',
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(unlock).not.toHaveBeenCalled();
  });

  it('does not include read-only discovery objects in bulk activation', async () => {
    const get = vi.fn(async () => readResult());
    const fetch = vi.fn();
    const baseContext = usingService(get);
    const context = {
      ...baseContext,
      client: { ...baseContext.client, fetch },
    } as unknown as AdkContext;
    const object = await new AdkAuthorizationDefault(
      context,
      paddedAuthDefaultName,
    ).load();
    const set = new AdkObjectSet(context);
    set.add(object);

    const result = await set.activateAll();

    expect(result).toMatchObject({ success: 0, failed: 1 });
    expect(result.messages[0]).toMatch(/read-only/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects mismatched object identity before loading data', async () => {
    const xml = authorizationDefaultXml.replace(
      'adtcore:name="ZFM_DEMO_AUTH                 RF"',
      'adtcore:name="ZOTHER_DEFAULT                     RF"',
    );
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    await expect(object.load()).rejects.toThrow('mismatched metadata');
    expect(object.isLoaded).toBe(false);
    expect(() => object.objectUri).toThrow('discovery-dependent');
  });

  it('fails closed when language evidence is absent', async () => {
    const xml = authorizationDefaultXml.replace(
      ' adtcore:masterLanguage="EN"',
      '',
    );
    const get = vi.fn(async () => readResult(xml));
    const object = new AdkAuthorizationDefault(
      usingService(get),
      paddedAuthDefaultName,
    );

    await expect(object.load()).rejects.toThrow('incomplete');
    expect(object.isLoaded).toBe(false);
  });

  it('rejects a response without the sush root element', async () => {
    const failing = usingService(async () => ({
      response: { other: {} },
      collectionUri: '/sap/bc/adt/discovered/sush',
      objectUri: '/sap/bc/adt/discovered/sush/demo',
    }));
    const misshaped = new AdkAuthorizationDefault(
      failing,
      paddedAuthDefaultName,
    );

    await expect(misshaped.load()).rejects.toThrow('no sush root');
    expect(misshaped.isLoaded).toBe(false);
  });

  it('propagates a GET failure unchanged', async () => {
    const missing = Object.assign(new Error('Not found'), { status: 404 });
    const get = vi.fn(async () => {
      throw missing;
    });
    const object = new AdkAuthorizationDefault(
      usingService(get as never),
      paddedAuthDefaultName,
    );

    await expect(object.load()).rejects.toBe(missing);
    expect(object.isLoaded).toBe(false);
  });
});
