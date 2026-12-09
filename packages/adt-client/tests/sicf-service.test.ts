import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/client';
import {
  HttpServicesService,
  createHttpServicesService,
  hasInvalidSicfServiceName,
  validateHttpServiceCollectionHref,
} from '../src/services/sicf';

const scheme = 'http://www.sap.com/adt/connectivity';
const term = 'http';
const objectName = 'ZTEST_SICF000000000000000000';

interface CollectionInput {
  href: string;
  scheme?: string;
  term?: string;
}

function clientDouble(
  collections: CollectionInput[],
  get = vi.fn().mockResolvedValue({ abap: {} }),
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
      sicf: { get },
    } as unknown as AdtClientType,
    getDiscovery,
    get,
  };
}

describe('HTTP service discovery service', () => {
  it('resolves the exact discovery category and reads through the dynamic contract path', async () => {
    const { adt, getDiscovery, get } = clientDouble([
      { href: '/sap/bc/adt/ucon/httpservices/' },
    ]);
    const service = createHttpServicesService(adt);

    const result = await service.get(objectName);

    expect(getDiscovery).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/ucon/httpservices',
      name: objectName,
    });
    expect(result.collectionUri).toBe('/sap/bc/adt/ucon/httpservices');
    expect(result.objectUri).toBe(
      '/sap/bc/adt/ucon/httpservices/ztest_sicf000000000000000000',
    );
    expect(result.response).toEqual({ abap: {} });
  });

  it('reuses the resolved collection across object reads', async () => {
    const { adt, getDiscovery } = clientDouble([
      { href: '/sap/bc/adt/ucon/httpservices/' },
    ]);
    const service = createHttpServicesService(adt);

    await service.get(objectName);
    await service.get(`${objectName}_SECOND`);

    expect(getDiscovery).toHaveBeenCalledOnce();
  });

  it('does not cache a failed collection resolution', async () => {
    const { adt, getDiscovery } = clientDouble([
      { href: '/sap/bc/adt/ucon/httpservices/' },
    ]);
    getDiscovery
      .mockRejectedValueOnce(new Error('temporary discovery failure'))
      .mockResolvedValue({
        service: {
          workspace: [
            {
              collection: [
                {
                  href: '/sap/bc/adt/ucon/httpservices/',
                  category: [{ scheme, term }],
                },
              ],
            },
          ],
        },
      });
    const service = createHttpServicesService(adt);

    await expect(service.get(objectName)).rejects.toThrow(
      'temporary discovery failure',
    );
    await expect(service.get(objectName)).resolves.toMatchObject({
      collectionUri: '/sap/bc/adt/ucon/httpservices',
    });
    expect(getDiscovery).toHaveBeenCalledTimes(2);
  });

  it('fails malformed runtime input closed with typed unsupported errors', async () => {
    const { adt } = clientDouble([{ href: '/sap/bc/adt/ucon/httpservices/' }]);
    const service = createHttpServicesService(adt);

    await expect(service.get(1 as never)).rejects.toMatchObject({
      code: 'SICF_OBJECT_NAME_INVALID',
    });
    expect(() => validateHttpServiceCollectionHref(1)).toThrowError(
      expect.objectContaining({ code: 'SICF_DISCOVERY_HREF_UNSAFE' }),
    );
  });

  it('requires exact category scheme and term matching', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/ucon/wrong-scheme', scheme: `${scheme}/` },
      { href: '/sap/bc/adt/ucon/wrong-term', term: 'HTTP' },
    ]);
    const service = createHttpServicesService(adt);

    await expect(service.get(objectName)).rejects.toMatchObject({
      code: 'SICF_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '/sap/bc/adt/ucon/httpservices?sap-client=100',
    '/sap/bc/adt/ucon/httpservices#fragment',
    '/sap/bc/adt/ucon\\httpservices',
    '/sap/bc/adt/ucon/white space',
    'https://evil.example/sap/bc/adt/ucon/httpservices',
    '//evil.example/sap/bc/adt/ucon/httpservices',
    '/sap/bc/adt/ucon/../httpservices',
    '/sap/bc/adt/ucon/%2e%2e/httpservices',
    '/sap/bc/adt/ucon/%E0%A4%A',
    '/sap/bc/adt/ucon/httpservices%5Cnested',
    '/sap/bc/adt/ucon/httpservices%3Fquery',
    '/sap/bc/adt/ucon/httpservices%23fragment',
    '/sap/bc/adt/ucon/white%20space',
    '/sap/bc/adt-not/ucon/httpservices',
    '/sap/bc/adt/',
  ])('rejects unsafe discovery href %s before any object GET', async (href) => {
    const { adt, get } = clientDouble([{ href }]);
    const service = createHttpServicesService(adt);

    await expect(service.get(objectName)).rejects.toMatchObject({
      code: 'SICF_DISCOVERY_HREF_UNSAFE',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed when discovery has no matching collection', async () => {
    const { adt, get } = clientDouble([], vi.fn());
    const service = createHttpServicesService(adt);

    await expect(service.get(objectName)).rejects.toMatchObject({
      code: 'SICF_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed on ambiguous discovery collection hrefs', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/ucon/httpservices-one' },
      { href: '/sap/bc/adt/ucon/httpservices-two' },
    ]);
    const service = createHttpServicesService(adt);

    await expect(service.get(objectName)).rejects.toMatchObject({
      code: 'SICF_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['   ', '.', '..', '../foo', 'foo/../bar', 'foo\\bar', 'Z\uD800'])(
    'rejects invalid object name %s before discovery resolution',
    async (name) => {
      const { adt, getDiscovery, get } = clientDouble([
        { href: '/sap/bc/adt/ucon/httpservices' },
      ]);
      const service = createHttpServicesService(adt);

      await expect(service.get(name)).rejects.toMatchObject({
        code: 'SICF_OBJECT_NAME_INVALID',
      });
      expect(getDiscovery).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    },
  );

  const paddedIcfKey = 'ZMY_ICF_SVC    005056AABBCCDDEEFF0011223';

  it('encodes internal spaces of the 40-char padded CTS key into one path segment', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/ucon/httpservices/' },
    ]);
    const service = createHttpServicesService(adt);

    const result = await service.get(paddedIcfKey);

    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/ucon/httpservices',
      name: paddedIcfKey,
    });
    expect(result.objectUri).toBe(
      '/sap/bc/adt/ucon/httpservices/zmy_icf_svc%20%20%20%20005056aabbccddeeff0011223',
    );
  });

  it.each([
    '   ',
    ' ZMY_ICF_SVC',
    'ZMY_ICF_SVC ',
    '.',
    '..',
    'foo/bar',
    'foo\\bar',
    'foo?bar',
    'foo#bar',
    '\u0007bell',
    'ZMY\u00a0ICF',
    'ZMY\u2000ICF',
    'ZMY\u0085ICF',
    'ZMY\u009fICF',
  ])('rejects the invalid SICF name %s directly', (name) => {
    expect(hasInvalidSicfServiceName(name)).toBe(true);
  });

  it.each(['ZMY_ICF_SVC', paddedIcfKey])(
    'accepts the SICF name %j including internal spaces',
    (name) => {
      expect(hasInvalidSicfServiceName(name)).toBe(false);
    },
  );

  it('trims trailing collection slashes but keeps exactly one object segment', () => {
    expect(
      validateHttpServiceCollectionHref('/sap/bc/adt/ucon/httpservices///'),
    ).toBe('/sap/bc/adt/ucon/httpservices');
  });

  it('is exposed on the aggregate client services surface', () => {
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    expect(client.services.httpServices).toBeInstanceOf(HttpServicesService);
  });

  it('resolves discovery and reads the typed object through the real client stack', async () => {
    const discoveryXml = `<?xml version="1.0" encoding="UTF-8"?>
      <app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
        <app:workspace>
          <app:collection href="/sap/bc/adt/ucon/httpservices/">
            <atom:category scheme="http://www.sap.com/adt/connectivity" term="http"/>
          </app:collection>
        </app:workspace>
      </app:service>`;
    const objectXml = `<?xml version="1.0" encoding="UTF-8"?>
      <http:abap xmlns:http="http://www.sap.com/uc_object_type_group/http/abapxml" xmlns:adtcore="http://www.sap.com/adt/core"
        adtcore:name="${objectName}" adtcore:type="HTTP" adtcore:description="Test HTTP service" adtcore:language="EN" adtcore:masterLanguage="EN"
        http:handler_servicehandler="ZCL_TEST_HANDLER" http:handler_serviceorder="1" http:header_parent="PARENTGUID"
        http:header_canonicalurl="/sap/bc/ztest" http:header_icf_name="ZTEST" http:header_icfparguid="PARENTGUID"
        http:text_lang="EN" http:text_shorttext="Test HTTP service">
        <adtcore:packageRef adtcore:name="ZTEST_PACKAGE"/>
      </http:abap>`;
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
        'https://sap.example.test/sap/bc/adt/ucon/httpservices/ztest_sicf000000000000000000?sap-client=100'
      ) {
        return new Response(objectXml, {
          headers: {
            'content-type': 'application/vnd.sap.adt.uconn.http.v1+xml',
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

      const result = await client.services.httpServices.get(objectName);

      expect(urls).toEqual([
        'https://sap.example.test/sap/bc/adt/discovery?sap-client=100',
        'https://sap.example.test/sap/bc/adt/ucon/httpservices/ztest_sicf000000000000000000?sap-client=100',
      ]);
      if (!('abap' in result.response)) {
        throw new Error('Expected HTTP service root');
      }
      expect(result.response.abap.name).toBe(objectName);
      expect(result.response.abap.handler_servicehandler).toBe(
        'ZCL_TEST_HANDLER',
      );
      expect(result.objectUri).toBe(
        '/sap/bc/adt/ucon/httpservices/ztest_sicf000000000000000000',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
