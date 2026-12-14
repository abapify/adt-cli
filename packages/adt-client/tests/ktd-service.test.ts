import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/client';
import {
  createKtdDocumentsService,
  hasInvalidKtdDocumentName,
  KtdDocumentsService,
  validateKtdDocumentCollectionHref,
} from '../src/services/ktd';

const scheme = 'http://www.sap.com/wbobj/textobj';
const term = 'sktdtyp';

interface CollectionInput {
  href: string;
  scheme?: string;
  term?: string;
}

function clientDouble(
  collections: CollectionInput[],
  get = vi.fn().mockResolvedValue({ docu: {} }),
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
      ktd: { get },
    } as unknown as AdtClientType,
    getDiscovery,
    get,
  };
}

describe('knowledge transfer document discovery service', () => {
  it('resolves the exact discovery category and reads through the dynamic contract path', async () => {
    const { adt, getDiscovery, get } = clientDouble([
      { href: '/sap/bc/adt/documentation/ktd/documents' },
    ]);
    const service = createKtdDocumentsService(adt);

    const result = await service.get('ZKT_DEMO_DOC');

    expect(getDiscovery).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/documentation/ktd/documents',
      name: 'ZKT_DEMO_DOC',
    });
    expect(result.collectionUri).toBe(
      '/sap/bc/adt/documentation/ktd/documents',
    );
    expect(result.objectUri).toBe(
      '/sap/bc/adt/documentation/ktd/documents/zkt_demo_doc',
    );
    expect(result.response).toEqual({ docu: {} });
  });

  it('encodes /NS/ namespaced names into one path segment', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/documentation/ktd/documents' },
    ]);
    const service = createKtdDocumentsService(adt);

    const result = await service.get('/NS/ZKT_DEMO');

    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/documentation/ktd/documents',
      name: '/NS/ZKT_DEMO',
    });
    expect(result.objectUri).toBe(
      '/sap/bc/adt/documentation/ktd/documents/%2Fns%2Fzkt_demo',
    );
  });

  it('fails malformed runtime input closed with typed unsupported errors', async () => {
    const { adt } = clientDouble([
      { href: '/sap/bc/adt/documentation/ktd/documents' },
    ]);
    const service = createKtdDocumentsService(adt);

    await expect(service.get(1 as never)).rejects.toMatchObject({
      code: 'SKTD_OBJECT_NAME_INVALID',
    });
    expect(() => validateKtdDocumentCollectionHref(1)).toThrowError(
      expect.objectContaining({ code: 'SKTD_DISCOVERY_HREF_UNSAFE' }),
    );
  });

  it('requires exact category scheme and term matching', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/wrong-scheme', scheme: `${scheme}/` },
      { href: '/sap/bc/adt/discovered/wrong-term', term: 'SKTDTYP' },
      { href: '/sap/bc/adt/discovered/wrong-term', term: 'suso' },
    ]);
    const service = createKtdDocumentsService(adt);

    await expect(service.get('ZKT_DEMO_DOC')).rejects.toMatchObject({
      code: 'SKTD_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '/sap/bc/adt/documentation/ktd/documents?sap-client=100',
    '/sap/bc/adt/documentation/ktd/documents#fragment',
    '/sap/bc/adt/documentation\\ktd',
    '/sap/bc/adt/documentation/white space',
    'https://evil.example/sap/bc/adt/documentation/ktd/documents',
    '//evil.example/sap/bc/adt/documentation/ktd/documents',
    '/sap/bc/adt/documentation/../ktd/documents',
    '/sap/bc/adt/documentation/%2e%2e/ktd',
    '/sap/bc/adt/documentation/%E0%A4%A',
    '/sap/bc/adt/documentation/ktd/documents%5Cnested',
    '/sap/bc/adt/documentation/ktd/documents%3Fquery',
    '/sap/bc/adt/documentation/ktd/documents%23fragment',
    '/sap/bc/adt-not/documentation/ktd/documents',
    '/sap/bc/adt/',
  ])('rejects unsafe discovery href %s before any object GET', async (href) => {
    const { adt, get } = clientDouble([{ href }]);
    const service = createKtdDocumentsService(adt);

    await expect(service.get('ZKT_DEMO_DOC')).rejects.toMatchObject({
      code: 'SKTD_DISCOVERY_HREF_UNSAFE',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed when discovery has no matching collection', async () => {
    const { adt, get } = clientDouble([], vi.fn());
    const service = createKtdDocumentsService(adt);

    await expect(service.get('ZKT_DEMO_DOC')).rejects.toMatchObject({
      code: 'SKTD_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails closed on ambiguous discovery collection hrefs', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/documentation/ktd/documents-one' },
      { href: '/sap/bc/adt/documentation/ktd/documents-two' },
    ]);
    const service = createKtdDocumentsService(adt);

    await expect(service.get('ZKT_DEMO_DOC')).rejects.toMatchObject({
      code: 'SKTD_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('evicts a failed discovery resolution so the next call retries', async () => {
    const getDiscovery = vi
      .fn()
      .mockRejectedValueOnce(new Error('discovery down'))
      .mockResolvedValueOnce({
        service: {
          workspace: [
            {
              collection: [
                {
                  href: '/sap/bc/adt/documentation/ktd/documents',
                  category: [{ scheme, term }],
                },
              ],
            },
          ],
        },
      });
    const adt = {
      discovery: { getDiscovery },
      ktd: { get: vi.fn().mockResolvedValue({ docu: {} }) },
    } as unknown as AdtClientType;
    const service = createKtdDocumentsService(adt);

    await expect(service.get('ZKT_DEMO_DOC')).rejects.toThrow('discovery down');
    await expect(service.get('ZKT_DEMO_DOC')).resolves.toMatchObject({
      objectUri: '/sap/bc/adt/documentation/ktd/documents/zkt_demo_doc',
    });
    expect(getDiscovery).toHaveBeenCalledTimes(2);
  });

  it.each([
    '',
    '   ',
    ' ZKT_DEMO',
    'ZKT_DEMO ',
    '.',
    '..',
    'foo\\bar',
    'foo?bar',
    'foo#bar',
    '\u0007bell',
    'ZKT_DEMO\u00a0DOC',
    'ZKT_DEMO\u2000DOC',
    'ZKT_DEMO\u0085DOC',
    'ZKT_DEMO\u009fDOC',
    'ZKT_DEMO_DOC_THAT_IS_WAY_TOO_LONG_FOR_SKTD',
  ])('rejects invalid object name %j before discovery resolution', (name) => {
    expect(hasInvalidKtdDocumentName(name)).toBe(true);
  });

  it.each(['ZKT_DEMO_DOC', '/NS/ZKT_DEMO', 'ZKT1'])(
    'accepts the SKTD name %j including /NS/ namespace names',
    (name) => {
      expect(hasInvalidKtdDocumentName(name)).toBe(false);
    },
  );
  it('trims trailing collection slashes but keeps exactly one object segment', () => {
    expect(
      validateKtdDocumentCollectionHref(
        '/sap/bc/adt/documentation/ktd/documents///',
      ),
    ).toBe('/sap/bc/adt/documentation/ktd/documents');
  });

  it('is exposed on the aggregate client services surface', () => {
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });

    expect(client.services.ktdDocuments).toBeInstanceOf(KtdDocumentsService);
  });

  it('resolves discovery and reads the typed object through the real client stack', async () => {
    const discoveryXml = `<?xml version="1.0" encoding="UTF-8"?>
      <app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
        <app:workspace>
          <app:collection href="/sap/bc/adt/documentation/ktd/documents/">
            <atom:category scheme="http://www.sap.com/wbobj/textobj" term="sktdtyp"/>
          </app:collection>
        </app:workspace>
      </app:service>`;
    const objectXml = `<?xml version="1.0" encoding="UTF-8"?>
      <sktd:docu xmlns:sktd="http://www.sap.com/wbobj/texts/sktd"
        xmlns:adtcore="http://www.sap.com/adt/core"
        adtcore:name="ZKT_DEMO_DOC" adtcore:type="SKTD"
        adtcore:description="Demo knowledge transfer document"
        adtcore:language="EN" adtcore:masterLanguage="EN">
        <adtcore:packageRef adtcore:name="ZDEMO_PACKAGE"/>
        <sktd:refObject adtcore:uri="/sap/bc/adt/oo/classes/zcl_demo_subject" adtcore:type="CLAS/OC" adtcore:name="ZCL_DEMO_SUBJECT"/>
        <sktd:element>
          <sktd:id>ROOT</sktd:id>
          <adtcore:objectReference adtcore:uri="/sap/bc/adt/oo/classes/zcl_demo_subject" adtcore:type="CLAS/OC" adtcore:name="ZCL_DEMO_SUBJECT"/>
        </sktd:element>
      </sktd:docu>`;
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
        'https://sap.example.test/sap/bc/adt/documentation/ktd/documents/zkt_demo_doc?sap-client=100'
      ) {
        return new Response(objectXml, {
          headers: { 'content-type': 'application/vnd.sap.adt.sktdv2+xml' },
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

      const result = await client.services.ktdDocuments.get('ZKT_DEMO_DOC');

      expect(urls).toEqual([
        'https://sap.example.test/sap/bc/adt/discovery?sap-client=100',
        'https://sap.example.test/sap/bc/adt/documentation/ktd/documents/zkt_demo_doc?sap-client=100',
      ]);
      if (!('docu' in result.response)) {
        throw new Error('Expected knowledge transfer document root');
      }
      expect(result.response.docu.name).toBe('ZKT_DEMO_DOC');
      expect(result.response.docu.refObject.name).toBe('ZCL_DEMO_SUBJECT');
      expect(result.objectUri).toBe(
        '/sap/bc/adt/documentation/ktd/documents/zkt_demo_doc',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
