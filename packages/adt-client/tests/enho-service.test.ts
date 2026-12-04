import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import {
  createEnhancementImplementationsService,
  validateEnhancementImplementationCollectionHref,
} from '../src/services/enho';

const scheme = 'http://www.sap.com/wbobj/enhancements';
const term = 'enhoxhh';

function clientDouble(
  collections: Array<{ href: string; scheme?: string; term?: string }>,
  get = vi.fn().mockResolvedValue({ enhancementImplementation: {} }),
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
      enhancements: { enhoxhhDiscovery: { get } },
    } as unknown as AdtClientType,
    getDiscovery,
    get,
  };
}

describe('enhancement implementation discovery service', () => {
  it('resolves exact enhoxhh discovery evidence and appends one encoded object segment', async () => {
    const { adt, getDiscovery, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/enhoxhh/' },
    ]);
    const service = createEnhancementImplementationsService(adt);

    const result = await service.get('/FIX/TEST_ENHO');

    expect(getDiscovery).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/enhoxhh',
      name: '/FIX/TEST_ENHO',
    });
    expect(result.collectionUri).toBe('/sap/bc/adt/discovered/enhoxhh');
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/enhoxhh/%2Ffix%2Ftest_enho',
    );
    expect(result.response).toEqual({ enhancementImplementation: {} });
  });

  it('requires exact scheme and term matching', async () => {
    const { adt, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/wrong-scheme', scheme: `${scheme}/` },
      { href: '/sap/bc/adt/discovered/wrong-term', term: 'enhoxhb' },
    ]);
    const service = createEnhancementImplementationsService(adt);

    await expect(service.get('ZE_TEST_ENHO')).rejects.toMatchObject({
      code: 'ENHO_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    '/sap/bc/adt/discovered/enhoxhh?sap-client=100',
    '/sap/bc/adt/discovered/enhoxhh#fragment',
    '/sap/bc/adt/discovered\\enhoxhh',
    '/sap/bc/adt/discovered/white space',
    'https://evil.example/sap/bc/adt/discovered/enhoxhh',
    '//evil.example/sap/bc/adt/discovered/enhoxhh',
    '/sap/bc/adt/discovered/../enhoxhh',
    '/sap/bc/adt/discovered/%2e%2e/enhoxhh',
    '/sap/bc/adt/discovered/%E0%A4%A',
    '/sap/bc/adt/discovered/enhoxhh%5Cnested',
    '/sap/bc/adt/discovered/enhoxhh%3Fquery',
    '/sap/bc/adt/discovered/enhoxhh%23fragment',
    '/sap/bc/adt/discovered/white%20space',
    '/sap/bc/adt-not/discovered/enhoxhh',
    '/sap/bc/adt/',
  ])('rejects unsafe discovery href %s before object GET', async (href) => {
    const { adt, get } = clientDouble([{ href }]);
    const service = createEnhancementImplementationsService(adt);

    await expect(service.get('ZE_TEST_ENHO')).rejects.toMatchObject({
      code: 'ENHO_DISCOVERY_HREF_UNSAFE',
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('fails malformed runtime input closed with typed unsupported errors', async () => {
    const { adt, getDiscovery, get } = clientDouble([
      { href: '/sap/bc/adt/discovered/enhoxhh/' },
    ]);
    const service = createEnhancementImplementationsService(adt);

    await expect(service.get(1 as unknown as string)).rejects.toMatchObject({
      code: 'ENHO_OBJECT_NAME_INVALID',
    });
    expect(getDiscovery).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(() =>
      validateEnhancementImplementationCollectionHref(1),
    ).toThrowError(
      expect.objectContaining({ code: 'ENHO_DISCOVERY_HREF_UNSAFE' }),
    );
  });
});
