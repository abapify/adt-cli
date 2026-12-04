import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/client';
import {
  createSetGetParametersService,
  SetGetParametersService,
  validateSetGetParameterCollectionHref,
} from '../src/services/setgetparameters';

const scheme = 'http://www.sap.com/wbobj/setgetparameters';
const term = 'parar';

interface CollectionInput {
  href: string;
  scheme?: string;
  term?: string;
}

function clientDouble(
  collections: CollectionInput[],
  get = vi.fn().mockResolvedValue({ setGetParameter: {} }),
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
      setgetparameters: { get },
    } as unknown as AdtClientType,
    getDiscovery,
    get,
  };
}

describe('SET/GET parameter discovery service', () => {
  it('resolves the exact discovery category and reads through the dynamic contract path', async () => {
    const { adt, getDiscovery, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/parameters/' },
    ]);
    const service = createSetGetParametersService(adt);

    const result = await service.get('/FIX/TEST_PARAM');

    expect(getDiscovery).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/parameters',
      name: '/FIX/TEST_PARAM',
    });
    expect(result.collectionUri).toBe('/sap/bc/adt/discovered/parameters');
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/parameters/%2Ffix%2Ftest_param',
    );
    expect(result.response).toEqual({ setGetParameter: {} });
  });

  it('fails malformed runtime input closed with typed unsupported errors', async () => {
    const { adt } = clientDouble([
      { href: '/sap/bc/adt/discovered/parameters/' },
    ]);
    const service = createSetGetParametersService(adt);

    await expect(service.get(1 as never)).rejects.toMatchObject({
      code: 'SETGETPARAMETERS_OBJECT_NAME_INVALID',
    });
    expect(() => validateSetGetParameterCollectionHref(1)).toThrowError(
      expect.objectContaining({
        code: 'SETGETPARAMETERS_DISCOVERY_HREF_UNSAFE',
      }),
    );
  });

  it('requires exact category scheme and term matching', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/wrong-scheme', scheme: `${scheme}/` },
      { href: '/sap/bc/adt/discovered/wrong-term', term: 'PARA' },
    ]);
    const service = createSetGetParametersService(adt);

    await expect(service.get('ZTEST_PARAM')).rejects.toMatchObject({
      code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '/sap/bc/adt/discovered/parameters?sap-client=100',
    '/sap/bc/adt/discovered/parameters#fragment',
    '/sap/bc/adt/discovered\\parameters',
    '/sap/bc/adt/discovered/white space',
    ' https://evil.example/sap/bc/adt/discovered/parameters',
    'https://evil.example/sap/bc/adt/discovered/parameters',
    '//evil.example/sap/bc/adt/discovered/parameters',
    '/sap/bc/adt/discovered/../parameters',
    '/sap/bc/adt/discovered/%2e%2e/parameters',
    '/sap/bc/adt/discovered/%E0%A4%A',
    '/sap/bc/adt/discovered/parameters%5Cnested',
    '/sap/bc/adt/discovered/parameters%3Fquery',
    '/sap/bc/adt/discovered/parameters%23fragment',
    '/sap/bc/adt/discovered/white%20space',
    '/sap/bc/adt-not/discovered/parameters',
    '/sap/bc/adt/',
  ])('rejects unsafe discovery href %s before any object GET', async (href) => {
    const { adt, get } = clientDouble([{ href }]);
    const service = createSetGetParametersService(adt);

    await expect(service.get('ZTEST_PARAM')).rejects.toMatchObject({
      code: 'SETGETPARAMETERS_DISCOVERY_HREF_UNSAFE',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed when discovery has no matching collection', async () => {
    const { adt, get } = clientDouble([], vi.fn());
    const service = createSetGetParametersService(adt);

    await expect(service.get('ZTEST_PARAM')).rejects.toMatchObject({
      code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed on ambiguous discovery collection hrefs', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/parameters-one' },
      { href: '/sap/bc/adt/discovered/parameters-two' },
    ]);
    const service = createSetGetParametersService(adt);

    await expect(service.get('ZTEST_PARAM')).rejects.toMatchObject({
      code: 'SETGETPARAMETERS_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['   ', '.', '..', '../foo', 'foo/../bar', 'foo\\bar'])(
    'rejects invalid object name %s before discovery resolution',
    async (name) => {
      const { adt, getDiscovery, get } = clientDouble([
        { href: '/sap/bc/adt/discovered/parameters' },
      ]);
      const service = createSetGetParametersService(adt);

      await expect(service.get(name)).rejects.toMatchObject({
        code: 'SETGETPARAMETERS_OBJECT_NAME_INVALID',
      });
      expect(getDiscovery).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    },
  );

  it('trims trailing collection slashes but keeps exactly one object segment', () => {
    expect(
      validateSetGetParameterCollectionHref(
        '/sap/bc/adt/discovered/parameters///',
      ),
    ).toBe('/sap/bc/adt/discovered/parameters');
  });

  it('is exposed on the aggregate client services surface', () => {
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    expect(client.services.setGetParameters).toBeInstanceOf(
      SetGetParametersService,
    );
  });

  it('resolves discovery and reads the typed object through the real client stack', async () => {
    const discoveryXml = `<?xml version="1.0" encoding="UTF-8"?>
      <app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
        <app:workspace>
          <app:collection href="/sap/bc/adt/discovered/parameters/">
            <atom:category scheme="http://www.sap.com/wbobj/setgetparameters" term="parar"/>
          </app:collection>
        </app:workspace>
      </app:service>`;
    const parameterXml = `<?xml version="1.0" encoding="UTF-8"?>
      <par:setGetParameter xmlns:par="http://www.sap.com/adt/setgetparameters"
        xmlns:adtcore="http://www.sap.com/adt/core"
        adtcore:name="ZTEST_PARAM"
        adtcore:type="PARA/R"
        adtcore:description="Test parameter"
        adtcore:language="EN"
        adtcore:masterLanguage="EN">
        <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
      </par:setGetParameter>`;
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
        'https://sap.example.test/sap/bc/adt/discovered/parameters/%2Ffix%2Ftest_param?sap-client=100'
      ) {
        return new Response(parameterXml, {
          headers: {
            'content-type': 'application/vnd.sap.adt.setgetparameters.v1+xml',
          },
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
        await client.services.setGetParameters.get('/FIX/TEST_PARAM');

      expect(urls).toEqual([
        'https://sap.example.test/sap/bc/adt/discovery?sap-client=100',
        'https://sap.example.test/sap/bc/adt/discovered/parameters/%2Ffix%2Ftest_param?sap-client=100',
      ]);
      expect(result.response.setGetParameter.name).toBe('ZTEST_PARAM');
      expect(result.objectUri).toBe(
        '/sap/bc/adt/discovered/parameters/%2Ffix%2Ftest_param',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
