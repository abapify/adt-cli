import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/client';
import {
  AuthorizationDefaultsService,
  createAuthorizationDefaultsService,
  hasInvalidAuthorizationDefaultName,
  validateAuthorizationDefaultCollectionHref,
} from '../src/services/sush';

const scheme = 'http://www.sap.com/aps/iam';
const term = 'sush';

interface CollectionInput {
  href: string;
  scheme?: string;
  term?: string;
}

function clientDouble(
  collections: CollectionInput[],
  get = vi.fn().mockResolvedValue({ sush: {} }),
) {
  const getDiscovery = vi.fn().mockResolvedValue({
    service: {
      workspace: [
        {
          collection: collections.map((collection) => ({
            href: collection.href,
            category: [
              {
                scheme: collection.scheme ?? scheme,
                term: collection.term ?? term,
              },
            ],
          })),
        },
      ],
    },
  });

  return {
    adt: {
      discovery: { getDiscovery },
      sush: { get },
    } as unknown as AdtClientType,
    getDiscovery,
    get,
  };
}

describe('authorization default discovery service', () => {
  it('resolves the exact discovery category and reads through the dynamic contract path', async () => {
    const { adt, getDiscovery, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/sush/' },
    ]);
    const service = createAuthorizationDefaultsService(adt);

    const result = await service.get('ZDEMO_SUSH');

    expect(getDiscovery).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/sush',
      name: 'ZDEMO_SUSH',
    });
    expect(result.collectionUri).toBe('/sap/bc/adt/discovered/sush');
    expect(result.objectUri).toBe('/sap/bc/adt/discovered/sush/zdemo_sush');
    expect(result.response).toEqual({ sush: {} });
  });

  it('encodes internal spaces of classic padded CTS keys into one path segment', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/sush/' },
    ]);
    const service = createAuthorizationDefaultsService(adt);
    const paddedName = 'ZFM_DEMO_AUTH                 RF';

    const result = await service.get(paddedName);

    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/sush',
      name: paddedName,
    });
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/sush/zfm_demo_auth%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20%20rf',
    );
  });

  it('fails malformed runtime input closed with typed unsupported errors', async () => {
    const { adt } = clientDouble([{ href: '/sap/bc/adt/discovered/sush/' }]);
    const service = createAuthorizationDefaultsService(adt);

    await expect(service.get(1 as never)).rejects.toMatchObject({
      code: 'SUSH_OBJECT_NAME_INVALID',
    });
    expect(() => validateAuthorizationDefaultCollectionHref(1)).toThrowError(
      expect.objectContaining({ code: 'SUSH_DISCOVERY_HREF_UNSAFE' }),
    );
  });

  it('requires exact category scheme and term matching', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/wrong-scheme', scheme: `${scheme}/` },
      { href: '/sap/bc/adt/discovered/wrong-term', term: 'SUSH' },
      { href: '/sap/bc/adt/discovered/wrong-term', term: 'suso' },
    ]);
    const service = createAuthorizationDefaultsService(adt);

    await expect(service.get('ZDEMO_SUSH')).rejects.toMatchObject({
      code: 'SUSH_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '/sap/bc/adt/discovered/sush?sap-client=100',
    '/sap/bc/adt/discovered/sush#fragment',
    '/sap/bc/adt/discovered\\sush',
    '/sap/bc/adt/discovered/white space',
    'https://evil.example/sap/bc/adt/discovered/sush',
    '//evil.example/sap/bc/adt/discovered/sush',
    '/sap/bc/adt/discovered/../sush',
    '/sap/bc/adt/discovered/%2e%2e/sush',
    '/sap/bc/adt/discovered/%E0%A4%A',
    '/sap/bc/adt/discovered/sush%5Cnested',
    '/sap/bc/adt/discovered/sush%3Fquery',
    '/sap/bc/adt/discovered/sush%23fragment',
    '/sap/bc/adt-not/discovered/sush',
    '/sap/bc/adt/',
  ])('rejects unsafe discovery href %s before any object GET', async (href) => {
    const { adt, get } = clientDouble([{ href }]);
    const service = createAuthorizationDefaultsService(adt);

    await expect(service.get('ZDEMO_SUSH')).rejects.toMatchObject({
      code: 'SUSH_DISCOVERY_HREF_UNSAFE',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed when discovery has no matching collection', async () => {
    const { adt, get } = clientDouble([], vi.fn());
    const service = createAuthorizationDefaultsService(adt);

    await expect(service.get('ZDEMO_SUSH')).rejects.toMatchObject({
      code: 'SUSH_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed on ambiguous discovery collection hrefs', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/sush-one' },
      { href: '/sap/bc/adt/discovered/sush-two' },
    ]);
    const service = createAuthorizationDefaultsService(adt);

    await expect(service.get('ZDEMO_SUSH')).rejects.toMatchObject({
      code: 'SUSH_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '   ',
    ' ZDEMO_SUSH',
    'ZDEMO_SUSH ',
    '.',
    '..',
    'foo/./bar',
    'foo/../bar',
    'foo/.',
    'foo/..',
    'foo\\bar',
    'foo?bar',
    'foo#bar',
    '\u0007bell',
    'ZDEMO\u00a0SUSH',
    'ZDEMO\u2000SUSH',
    'ZDEMO\u0085SUSH',
    'ZDEMO\u009fSUSH',
  ])('rejects invalid object name %s before discovery resolution', (name) => {
    expect(hasInvalidAuthorizationDefaultName(name)).toBe(true);
  });

  it.each([
    'ZDEMO_SUSH',
    'ZFM_DEMO_AUTH                 RF',
    '00112233445566778899AABBCCDDEEHT',
    'foo/bar',
    '/DEMO/ZFM_AUTH                RF',
  ])('accepts the SUSH name %j including internal spaces', (name) => {
    expect(hasInvalidAuthorizationDefaultName(name)).toBe(false);
  });

  it('encodes namespaced SUSH keys into exactly one URI path segment', async () => {
    const namespacedName = `${'/DEMO/ZFM_AUTH'.padEnd(30)}RF`;
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/sush/' },
    ]);
    const service = createAuthorizationDefaultsService(adt);

    const result = await service.get(namespacedName);

    expect(get).toHaveBeenCalledWith({
      collectionUri: expect.any(String),
      name: namespacedName,
    });
    expect(result.objectUri).toBe(
      `/sap/bc/adt/discovered/sush/${encodeURIComponent(
        namespacedName.toLowerCase(),
      )}`,
    );
  });

  it('trims trailing collection slashes but keeps exactly one object segment', () => {
    expect(
      validateAuthorizationDefaultCollectionHref(
        '/sap/bc/adt/discovered/sush///',
      ),
    ).toBe('/sap/bc/adt/discovered/sush');
  });

  it('is exposed on the aggregate client services surface', () => {
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    expect(client.services.authorizationDefaults).toBeInstanceOf(
      AuthorizationDefaultsService,
    );
  });

  it('resolves discovery and reads the typed object through the real client stack', async () => {
    const discoveryXml = `<?xml version="1.0" encoding="UTF-8"?>
      <app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
        <app:workspace>
          <app:collection href="/sap/bc/adt/discovered/sush/">
            <atom:category scheme="http://www.sap.com/aps/iam" term="sush"/>
          </app:collection>
        </app:workspace>
      </app:service>`;
    const objectXml = `<?xml version="1.0" encoding="UTF-8"?>
      <sush:sush xmlns:sush="http://www.sap.com/iam/sush" xmlns:adtcore="http://www.sap.com/adt/core"
        adtcore:name="ZDEMO_SUSH" adtcore:type="SUSH" adtcore:description="Test authorization default" adtcore:language="EN" adtcore:masterLanguage="EN">
        <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
        <sush:content><sush:name>ZDEMO_SUSH</sush:name><sush:type>RF</sush:type><sush:programID></sush:programID><sush:objectType></sush:objectType><sush:serviceType></sush:serviceType><sush:service></sush:service><sush:maintenanceMode>manual</sush:maintenanceMode><sush:abapLanguageVersion>standard</sush:abapLanguageVersion><sush:displayName>Demo authorization default</sush:displayName><sush:noDefaults></sush:noDefaults><sush:authObjects><sush:authObject><sush:objectName>S_DEMO_A</sush:objectName><sush:objectText>Demo authorization object</sush:objectText><sush:checkIndicator>X</sush:checkIndicator><sush:proposalStatus></sush:proposalStatus><sush:package></sush:package><sush:component></sush:component><sush:checkFlag>X</sush:checkFlag><sush:maintenanceStatus>defaultWithValues</sush:maintenanceStatus><sush:authFields><sush:authField><sush:fieldName>ACTVT</sush:fieldName><sush:fieldValueString></sush:fieldValueString><sush:disable>false</sush:disable><sush:variable></sush:variable><sush:authDefaultValues><sush:authDefaultValue><sush:fieldName>ACTVT</sush:fieldName><sush:low>01</sush:low><sush:high></sush:high></sush:authDefaultValue></sush:authDefaultValues></sush:authField></sush:authFields></sush:authObject></sush:authObjects></sush:content>
      </sush:sush>`;
    const urls: string[] = [];
    const fetch = vi.fn(async (input: unknown) => {
      const url = String(input);
      urls.push(url);
      if (
        url === 'https://sap.example.test/sap/bc/adt/discovery?sap-client=100'
      ) {
        return new Response(discoveryXml, {
          headers: { 'content-type': 'application/atomsvc+xml' },
        });
      }
      if (
        url ===
        'https://sap.example.test/sap/bc/adt/discovered/sush/zdemo_sush?sap-client=100'
      ) {
        return new Response(objectXml, {
          headers: { 'content-type': 'application/vnd.sap.adt.blues.v1+xml' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);

    try {
      const client = createAdtClient({
        baseUrl: 'https://sap.example.test',
        username: 'test',
        password: 'test',
        client: '100',
      });

      const result =
        await client.services.authorizationDefaults.get('ZDEMO_SUSH');

      expect(urls).toEqual([
        'https://sap.example.test/sap/bc/adt/discovery?sap-client=100',
        'https://sap.example.test/sap/bc/adt/discovered/sush/zdemo_sush?sap-client=100',
      ]);
      if (!('sush' in result.response)) {
        throw new Error('Expected authorization default root');
      }
      expect(result.response.sush.name).toBe('ZDEMO_SUSH');
      expect(
        result.response.sush.content.authObjects.authObject?.[0]?.objectName,
      ).toBe('S_DEMO_A');
      expect(result.objectUri).toBe('/sap/bc/adt/discovered/sush/zdemo_sush');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
