import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/client';
import {
  AuthorizationObjectsService,
  createAuthorizationObjectsService,
  validateAuthorizationObjectCollectionHref,
} from '../src/services/suso';

const scheme = 'http://www.sap.com/aps/iam';
const term = 'suso';

interface CollectionInput {
  href: string;
  scheme?: string;
  term?: string;
}

function clientDouble(
  collections: CollectionInput[],
  get = vi.fn().mockResolvedValue({ suso: {} }),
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
      suso: { get },
    } as unknown as AdtClientType,
    getDiscovery,
    get,
  };
}

describe('authorization object discovery service', () => {
  it('resolves the exact discovery category and reads through the dynamic contract path', async () => {
    const { adt, getDiscovery, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/authobjects/' },
    ]);
    const service = createAuthorizationObjectsService(adt);

    const result = await service.get('/FIX/ZTEST_AUTH');

    expect(getDiscovery).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/authobjects',
      name: '/FIX/ZTEST_AUTH',
    });
    expect(result.collectionUri).toBe('/sap/bc/adt/discovered/authobjects');
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/authobjects/%2Ffix%2Fztest_auth',
    );
    expect(result.response).toEqual({ suso: {} });
  });

  it('fails malformed runtime input closed with typed unsupported errors', async () => {
    const { adt } = clientDouble([
      { href: '/sap/bc/adt/discovered/authobjects/' },
    ]);
    const service = createAuthorizationObjectsService(adt);

    await expect(service.get(1 as never)).rejects.toMatchObject({
      code: 'SUSO_OBJECT_NAME_INVALID',
    });
    expect(() => validateAuthorizationObjectCollectionHref(1)).toThrowError(
      expect.objectContaining({ code: 'SUSO_DISCOVERY_HREF_UNSAFE' }),
    );
  });

  it('requires exact category scheme and term matching', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/wrong-scheme', scheme: `${scheme}/` },
      { href: '/sap/bc/adt/discovered/wrong-term', term: 'SUSO' },
    ]);
    const service = createAuthorizationObjectsService(adt);

    await expect(service.get('ZTEST_AUTH')).rejects.toMatchObject({
      code: 'SUSO_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '/sap/bc/adt/discovered/authobjects?sap-client=100',
    '/sap/bc/adt/discovered/authobjects#fragment',
    '/sap/bc/adt/discovered\\authobjects',
    '/sap/bc/adt/discovered/white space',
    'https://evil.example/sap/bc/adt/discovered/authobjects',
    '//evil.example/sap/bc/adt/discovered/authobjects',
    '/sap/bc/adt/discovered/../authobjects',
    '/sap/bc/adt/discovered/%2e%2e/authobjects',
    '/sap/bc/adt/discovered/%E0%A4%A',
    '/sap/bc/adt/discovered/authobjects%5Cnested',
    '/sap/bc/adt/discovered/authobjects%3Fquery',
    '/sap/bc/adt/discovered/authobjects%23fragment',
    '/sap/bc/adt/discovered/white%20space',
    '/sap/bc/adt-not/discovered/authobjects',
    '/sap/bc/adt/',
  ])('rejects unsafe discovery href %s before any object GET', async (href) => {
    const { adt, get } = clientDouble([{ href }]);
    const service = createAuthorizationObjectsService(adt);

    await expect(service.get('ZTEST_AUTH')).rejects.toMatchObject({
      code: 'SUSO_DISCOVERY_HREF_UNSAFE',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed when discovery has no matching collection', async () => {
    const { adt, get } = clientDouble([], vi.fn());
    const service = createAuthorizationObjectsService(adt);

    await expect(service.get('ZTEST_AUTH')).rejects.toMatchObject({
      code: 'SUSO_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed on ambiguous discovery collection hrefs', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/authobjects-one' },
      { href: '/sap/bc/adt/discovered/authobjects-two' },
    ]);
    const service = createAuthorizationObjectsService(adt);

    await expect(service.get('ZTEST_AUTH')).rejects.toMatchObject({
      code: 'SUSO_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['   ', '.', '..', '../foo', 'foo/../bar', 'foo\\bar'])(
    'rejects invalid object name %s before discovery resolution',
    async (name) => {
      const { adt, getDiscovery, get } = clientDouble([
        { href: '/sap/bc/adt/discovered/authobjects' },
      ]);
      const service = createAuthorizationObjectsService(adt);

      await expect(service.get(name)).rejects.toMatchObject({
        code: 'SUSO_OBJECT_NAME_INVALID',
      });
      expect(getDiscovery).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    },
  );

  it('trims trailing collection slashes but keeps exactly one object segment', () => {
    expect(
      validateAuthorizationObjectCollectionHref(
        '/sap/bc/adt/discovered/authobjects///',
      ),
    ).toBe('/sap/bc/adt/discovered/authobjects');
  });

  it('is exposed on the aggregate client services surface', () => {
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    expect(client.services.authorizationObjects).toBeInstanceOf(
      AuthorizationObjectsService,
    );
  });

  it('resolves discovery and reads the typed object through the real client stack', async () => {
    const discoveryXml = `<?xml version="1.0" encoding="UTF-8"?>
      <app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
        <app:workspace>
          <app:collection href="/sap/bc/adt/discovered/authobjects/">
            <atom:category scheme="http://www.sap.com/aps/iam" term="suso"/>
          </app:collection>
        </app:workspace>
      </app:service>`;
    const objectXml = `<?xml version="1.0" encoding="UTF-8"?>
      <suso:suso xmlns:suso="http://www.sap.com/iam/suso" xmlns:adtcore="http://www.sap.com/adt/core"
        adtcore:name="ZTEST_AUTH" adtcore:type="SUSO/B" adtcore:description="Test authorization object" adtcore:language="EN" adtcore:masterLanguage="EN">
        <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
        <suso:content><suso:objectClassName>TEST</suso:objectClassName><suso:objectClassDescription>Test class</suso:objectClassDescription><suso:abapLanguageVersion>standard</suso:abapLanguageVersion><suso:su22TraceFlag></suso:su22TraceFlag><suso:criticality></suso:criticality><suso:privileged></suso:privileged><suso:ownContext></suso:ownContext><suso:authFields><suso:authField><suso:name>ACTVT</suso:name><suso:description>Activity</suso:description><suso:activityField>true</suso:activityField><suso:searchHelp></suso:searchHelp><suso:disable>false</suso:disable></suso:authField></suso:authFields><suso:activities/><suso:activitiesExtensions/><suso:sia2References/><suso:sapnewRel/><suso:searchHelps/></suso:content>
      </suso:suso>`;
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
        'https://sap.example.test/sap/bc/adt/discovered/authobjects/%2Ffix%2Fztest_auth?sap-client=100'
      ) {
        return new Response(objectXml, {
          headers: { 'content-type': 'application/vnd.sap.adt.suso1+xml' },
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
        await client.services.authorizationObjects.get('/FIX/ZTEST_AUTH');

      expect(urls).toEqual([
        'https://sap.example.test/sap/bc/adt/discovery?sap-client=100',
        'https://sap.example.test/sap/bc/adt/discovered/authobjects/%2Ffix%2Fztest_auth?sap-client=100',
      ]);
      if (!('suso' in result.response)) {
        throw new Error('Expected authorization object root');
      }
      expect(result.response.suso.name).toBe('ZTEST_AUTH');
      expect(result.objectUri).toBe(
        '/sap/bc/adt/discovered/authobjects/%2Ffix%2Fztest_auth',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
