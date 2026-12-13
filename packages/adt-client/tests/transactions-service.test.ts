import { describe, expect, it, vi } from 'vitest';
import type {
  AdtClientType,
  TransactionMetadataResponse,
} from '@abapify/adt-contracts';
import { createTransactionsService } from '../src/services/transactions';
import { createAdtClient } from '../src/client';
import {
  beginAdtResponseEvidenceCapture,
  captureAdtResponseEvidence,
} from '../src/response-evidence';

const SOURCE_REL = 'http://www.sap.com/adt/relations/source';

const validAff = {
  formatVersion: '1',
  header: { description: 'Transaction', originalLanguage: 'en' },
  generalInformation: {
    transactionType: 'dialogTransaction',
    dialogTransaction: {
      programName: 'ZPROGRAM',
      programDynnr: '0100',
      stvMaintenanceMode: 'allowed',
    },
  },
};

interface EvidenceLink {
  href?: string;
  rel?: string;
  etag?: string;
}

function sourceLink(overrides: EvidenceLink = {}): EvidenceLink {
  return {
    href: 'source/main',
    rel: SOURCE_REL,
    etag: '202501011200000001',
    ...overrides,
  };
}

function transactionMetadata(
  links: EvidenceLink[] = [sourceLink()],
): TransactionMetadataResponse {
  return {
    blueSource: {
      name: 'ztran_test',
      type: 'TRAN',
      link: links,
    },
  } as TransactionMetadataResponse;
}

function responseWithEtag(etag: string | null): Response {
  const headers = new Headers();
  if (etag !== null) headers.set('etag', etag);
  return new Response('', { headers });
}

function captureResponseEvidence(etag: string | null): void {
  captureAdtResponseEvidence(
    responseWithEtag(etag),
    beginAdtResponseEvidenceCapture(),
  );
}

interface ClientDoubleOptions {
  links?: EvidenceLink[];
  sourceEtag?: string | null;
  captureSource?: boolean;
  sourceBody?: unknown;
  metadata?: unknown;
  discoveryHref?: string;
}

function clientDouble(options: ClientDoubleOptions = {}) {
  const href = options.discoveryHref ?? '/sap/bc/adt/discovered/transactions/';
  const metadata = Object.prototype.hasOwnProperty.call(options, 'metadata')
    ? options.metadata
    : transactionMetadata(options.links ?? [sourceLink()]);
  const get = vi.fn().mockResolvedValue(metadata);
  const getSource = vi.fn().mockImplementation(async () => {
    if (options.captureSource !== false) {
      captureResponseEvidence(
        options.sourceEtag === undefined
          ? '202501011200000001'
          : options.sourceEtag,
      );
    }
    return Object.prototype.hasOwnProperty.call(options, 'sourceBody')
      ? options.sourceBody
      : validAff;
  });
  const getDiscovery = vi.fn().mockResolvedValue({
    service: {
      workspace: [
        {
          collection: [
            {
              href,
              category: [
                { scheme: 'http://www.sap.com/wbobj/trant', term: 'trant' },
              ],
            },
          ],
        },
      ],
    },
  });
  const adt = {
    discovery: { getDiscovery },
    transactions: { get, getSource },
  } as unknown as AdtClientType;
  return { adt, get, getSource, getDiscovery };
}

describe('transactions service', () => {
  it('resolves exact trant discovery evidence and reads metadata plus source', async () => {
    const { adt, get, getSource } = clientDouble();
    const result =
      await createTransactionsService(adt).getWithSource('ZTRAN_TEST');
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/transactions',
      name: 'ZTRAN_TEST',
    });
    expect(getSource).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/transactions',
      name: 'ZTRAN_TEST',
    });
    expect(result.response).toEqual(transactionMetadata());
    expect(result.source).toEqual(validAff);
    expect(result.collectionUri).toBe('/sap/bc/adt/discovered/transactions');
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/transactions/ztran_test',
    );
  });

  it('verifies bare SAP ETag evidence through the real client stack', async () => {
    const etag = '202501011200000001';
    const discoveryXml = `<?xml version="1.0" encoding="UTF-8"?>
      <app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
        <app:workspace>
          <app:collection href="/sap/bc/adt/discovered/transactions/">
            <atom:category scheme="http://www.sap.com/wbobj/trant" term="trant"/>
          </app:collection>
        </app:workspace>
      </app:service>`;
    const metadataXml = `<?xml version="1.0" encoding="UTF-8"?>
      <blue:blueSource xmlns:blue="http://www.sap.com/wbobj/blue"
        xmlns:adtcore="http://www.sap.com/adt/core" xmlns:atom="http://www.w3.org/2005/Atom"
        adtcore:name="ZTRAN_TEST" adtcore:type="TRAN/T">
        <atom:link href="source/main" rel="${SOURCE_REL}" type="application/json" etag="${etag}"/>
      </blue:blueSource>`;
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
        'https://sap.example.test/sap/bc/adt/discovered/transactions/ztran_test?sap-client=100'
      ) {
        // The metadata response intentionally has no ETag header. The
        // parsed metadata body is the only metadata evidence required.
        return new Response(metadataXml, {
          headers: { 'content-type': 'application/vnd.sap.adt.blues.v2+xml' },
        });
      }
      if (
        url ===
        'https://sap.example.test/sap/bc/adt/discovered/transactions/ztran_test/source/main?sap-client=100'
      ) {
        return new Response(JSON.stringify(validAff), {
          headers: { 'content-type': 'application/json', etag },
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
        await client.services.transactions.getWithSource('ZTRAN_TEST');
      expect(result.source).toEqual(validAff);
      expect(urls).toContain(
        'https://sap.example.test/sap/bc/adt/discovered/transactions/ztran_test?sap-client=100',
      );
      expect(urls).toContain(
        'https://sap.example.test/sap/bc/adt/discovered/transactions/ztran_test/source/main?sap-client=100',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    'source/main',
    './source/main',
    './ztran_test/source/main',
    './ZTRAN_TEST/source/main',
    './%7Atran_test/source/main',
    '/sap/bc/adt/discovered/transactions/ztran_test/source/main',
    '/sap/bc/adt/discovered/transactions/%7atran_test/source/main',
  ])('accepts the evidenced href form %s', async (sourceHref) => {
    const { adt } = clientDouble({
      links: [sourceLink({ href: sourceHref })],
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).resolves.toMatchObject({ source: validAff });
  });

  it('treats exact ./source/main as object-relative for an object named SOURCE', async () => {
    const { adt } = clientDouble({
      links: [sourceLink({ href: './source/main' })],
    });
    await expect(
      createTransactionsService(adt).getWithSource('SOURCE'),
    ).resolves.toMatchObject({
      objectUri: '/sap/bc/adt/discovered/transactions/source',
      source: validAff,
    });
  });

  it('treats percent-encoded ./source/main equivalently for an object named SOURCE', async () => {
    const { adt } = clientDouble({
      links: [sourceLink({ href: './%73ource/main' })],
    });
    await expect(
      createTransactionsService(adt).getWithSource('SOURCE'),
    ).resolves.toMatchObject({ source: validAff });
  });

  it('still accepts the longer collection-relative form for an object named SOURCE', async () => {
    const { adt } = clientDouble({
      links: [sourceLink({ href: './source/source/main' })],
    });
    await expect(
      createTransactionsService(adt).getWithSource('SOURCE'),
    ).resolves.toMatchObject({ source: validAff });
  });

  it('accepts collection-relative href evidence for a percent-encoded namespace object segment', async () => {
    const { adt } = clientDouble({
      links: [sourceLink({ href: './%2Fzns%2Ftran/source/main' })],
    });
    await expect(
      createTransactionsService(adt).getWithSource('/ZNS/TRAN'),
    ).resolves.toMatchObject({
      objectUri: '/sap/bc/adt/discovered/transactions/%2Fzns%2Ftran',
      source: validAff,
    });
  });

  it('uses the first exact source relation link rather than a later exact link', async () => {
    const { adt } = clientDouble({
      links: [
        sourceLink({
          rel: `${SOURCE_REL}/other`,
          etag: '"non-exact"',
        }),
        sourceLink({ etag: '"first-exact"' }),
        sourceLink({ etag: '"second-exact"' }),
      ],
      sourceEtag: '"first-exact"',
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).resolves.toMatchObject({ source: validAff });
  });

  it('does not let a later matching exact link override a mismatched first exact link', async () => {
    const { adt } = clientDouble({
      links: [
        sourceLink({ etag: '"first-exact"' }),
        sourceLink({ etag: '"snapshot"' }),
      ],
      sourceEtag: '"snapshot"',
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      name: 'TransactionConsistencyError',
      kind: 'snapshot-mismatch',
      code: 'TRAN_SNAPSHOT_MISMATCH',
    });
  });

  it('returns a typed missing-link error instead of TypeError for malformed metadata shape', async () => {
    const { adt } = clientDouble({ metadata: {} });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      name: 'TransactionConsistencyError',
      kind: 'missing-evidence',
      code: 'TRAN_SOURCE_LINK_MISSING',
    });
  });

  it('preserves internal empty discovery path segments in href identity', async () => {
    const discoveryHref = '/sap/bc/adt/discovered//transactions/';
    const { adt } = clientDouble({
      discoveryHref,
      links: [
        sourceLink({
          href: '/sap/bc/adt/discovered//transactions/ztran_test/source/main',
        }),
      ],
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).resolves.toMatchObject({
      objectUri: '/sap/bc/adt/discovered//transactions/ztran_test',
      source: validAff,
    });
  });

  it('rejects single-slash href evidence when the requested path has an empty segment', async () => {
    const { adt } = clientDouble({
      discoveryHref: '/sap/bc/adt/discovered//transactions/',
      links: [
        sourceLink({
          href: '/sap/bc/adt/discovered/transactions/ztran_test/source/main',
        }),
      ],
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      kind: 'invalid-source-link',
      code: 'TRAN_SOURCE_LINK_TARGET_MISMATCH',
    });
  });

  it('rejects an extra slash after the relative href prefix', async () => {
    const { adt } = clientDouble({
      links: [sourceLink({ href: './/source/main' })],
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      kind: 'invalid-source-link',
      code: 'TRAN_SOURCE_LINK_HREF_UNSAFE',
    });
  });

  it('rejects C1 control characters in matching entity-tag evidence', async () => {
    const token = `snapshot${String.fromCharCode(0x85)}token`;
    const { adt } = clientDouble({
      links: [sourceLink({ etag: token })],
      sourceEtag: token,
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      kind: 'missing-evidence',
      code: 'TRAN_SOURCE_LINK_ETAG_MALFORMED',
    });
  });

  it('keeps concurrent reads isolated so their evidence cannot cross-contaminate', async () => {
    const { adt, get, getSource } = clientDouble();
    const pendingSources = new Map<string, () => void>();
    get.mockImplementation(async ({ name }: { name: string }) =>
      transactionMetadata([sourceLink({ etag: `"${name.toLowerCase()}"` })]),
    );
    getSource.mockImplementation(async ({ name }: { name: string }) => {
      await new Promise<void>((resolve) => {
        pendingSources.set(name, resolve);
      });
      captureResponseEvidence(`"${name.toLowerCase()}"`);
      return validAff;
    });
    const service = createTransactionsService(adt);
    const first = service.getWithSource('ZFIRST_TRAN');
    const second = service.getWithSource('ZSECOND_TRAN');
    await vi.waitFor(() => expect(pendingSources.size).toBe(2));

    pendingSources.get('ZSECOND_TRAN')?.();
    pendingSources.get('ZFIRST_TRAN')?.();

    await expect(second).resolves.toMatchObject({ source: validAff });
    await expect(first).resolves.toMatchObject({ source: validAff });
  });

  it('rejects valid but mismatched snapshot entity-tags', async () => {
    const { adt } = clientDouble({ sourceEtag: '"other-snapshot"' });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      name: 'TransactionConsistencyError',
      kind: 'snapshot-mismatch',
      code: 'TRAN_SNAPSHOT_MISMATCH',
    });
  });

  it('rejects a weak metadata entity-tag when the source response is strong', async () => {
    const { adt } = clientDouble({
      links: [sourceLink({ etag: 'W/"snapshot"' })],
      sourceEtag: '"snapshot"',
    });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      kind: 'snapshot-mismatch',
      code: 'TRAN_SNAPSHOT_MISMATCH',
    });
  });

  it.each([
    [
      'source capture is absent',
      { captureSource: false },
      'TRAN_CONSISTENCY_CAPTURE_MISSING',
    ],
    [
      'source response etag is absent',
      { sourceEtag: null },
      'TRAN_SOURCE_RESPONSE_ETAG_MISSING',
    ],
    [
      'source response etag is malformed',
      { sourceEtag: '"one", "two"' },
      'TRAN_SOURCE_RESPONSE_ETAG_MALFORMED',
    ],
    [
      'exact source relation is missing',
      { links: [] },
      'TRAN_SOURCE_LINK_MISSING',
    ],
    [
      'source link etag is missing',
      { links: [sourceLink({ etag: undefined })] },
      'TRAN_SOURCE_LINK_ETAG_MISSING',
    ],
    [
      'source link etag is malformed',
      { links: [sourceLink({ etag: 'token with space' })] },
      'TRAN_SOURCE_LINK_ETAG_MALFORMED',
    ],
    [
      'source link href is missing',
      { links: [sourceLink({ href: undefined })] },
      'TRAN_SOURCE_LINK_HREF_MISSING',
    ],
  ])('rejects when %s', async (_label, options, code) => {
    const { adt } = clientDouble(options);
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      name: 'TransactionConsistencyError',
      kind: 'missing-evidence',
      code,
    });
  });

  it.each([
    ['an external URL', 'https://evil.example/sap/bc/adt/x/source/main'],
    ['a network-path reference', '//evil.example/sap/bc/adt/x/source/main'],
    ['malformed percent encoding', '%ZZ'],
    ['a query component', 'source/main?sap-client=100'],
    ['a fragment component', 'source/main#fragment'],
    ['a backslash', 'source\\main'],
    ['dot-segment traversal', '../ztran_test/source/main'],
    ['encoded dot-segment traversal', '%2e%2e/ztran_test/source/main'],
    ['surrounding whitespace', ' source/main'],
  ])(
    'rejects %s as unsafe source-link evidence',
    async (_label, sourceHref) => {
      const { adt } = clientDouble({
        links: [sourceLink({ href: sourceHref })],
      });
      await expect(
        createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
      ).rejects.toMatchObject({
        name: 'TransactionConsistencyError',
        kind: 'invalid-source-link',
        code: 'TRAN_SOURCE_LINK_HREF_UNSAFE',
      });
    },
  );

  it.each([
    ['./other_transaction/source/main'],
    ['source/other'],
    ['/sap/bc/adt/discovered/transactions/other_transaction/source/main'],
    ['/sap/bc/adt/discovered/transactions/ztran_test'],
  ])('rejects wrong-target href %s', async (sourceHref) => {
    const { adt } = clientDouble({ links: [sourceLink({ href: sourceHref })] });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      name: 'TransactionConsistencyError',
      kind: 'invalid-source-link',
      code: 'TRAN_SOURCE_LINK_TARGET_MISMATCH',
    });
  });

  it('rejects wrong-category discovery evidence before object reads', async () => {
    const { adt, get, getSource, getDiscovery } = clientDouble();
    getDiscovery.mockResolvedValue({
      service: {
        workspace: [
          {
            collection: [
              {
                href: '/sap/bc/adt/discovered/transactions/',
                category: [
                  { scheme: 'http://www.sap.com/wbobj/trant', term: 'other' },
                ],
              },
            ],
          },
        ],
      },
    });
    await expect(
      createTransactionsService(adt).get('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      code: 'TRAN_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
    expect(getSource).not.toHaveBeenCalled();
  });

  it('rejects missing exact discovery evidence before object reads', async () => {
    const { adt, get, getSource, getDiscovery } = clientDouble();
    getDiscovery.mockResolvedValue({ service: { workspace: [] } });
    await expect(
      createTransactionsService(adt).get('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      code: 'TRAN_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
    expect(getSource).not.toHaveBeenCalled();
  });

  it('rejects ambiguous discovery evidence before object reads', async () => {
    const { adt, get, getSource, getDiscovery } = clientDouble();
    const collection = (href: string) => ({
      href,
      category: [{ scheme: 'http://www.sap.com/wbobj/trant', term: 'trant' }],
    });
    getDiscovery.mockResolvedValue({
      service: {
        workspace: [
          {
            collection: [
              collection('/sap/bc/adt/discovered/transactions/'),
              collection('/sap/bc/adt/discovered/transactions-alt/'),
            ],
          },
        ],
      },
    });
    await expect(
      createTransactionsService(adt).get('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      code: 'TRAN_DISCOVERY_COLLECTION_AMBIGUOUS',
    });
    expect(get).not.toHaveBeenCalled();
    expect(getSource).not.toHaveBeenCalled();
  });

  it('rejects unsafe discovery hrefs and invalid names before object reads', async () => {
    const { adt, get, getSource } = clientDouble({
      discoveryHref: 'https://evil.example/x',
    });
    await expect(
      createTransactionsService(adt).get('ZTRAN_TEST'),
    ).rejects.toMatchObject({ code: 'TRAN_DISCOVERY_HREF_UNSAFE' });
    await expect(
      createTransactionsService(adt).get('../ZTRAN_TEST'),
    ).rejects.toMatchObject({ code: 'TRAN_OBJECT_NAME_INVALID' });
    expect(get).not.toHaveBeenCalled();
    expect(getSource).not.toHaveBeenCalled();
  });

  it.each([
    ['a non-object root', null],
    ['an array root', []],
    ['the wrong format version', { ...validAff, formatVersion: '2' }],
    [
      'missing required header evidence',
      { ...validAff, header: { originalLanguage: 'en' } },
    ],
    [
      'an unknown transaction family',
      {
        ...validAff,
        generalInformation: { transactionType: 'unknownTransaction' },
      },
    ],
    [
      'a malformed nested transaction section',
      {
        ...validAff,
        generalInformation: {
          transactionType: 'dialogTransaction',
          dialogTransaction: 'ZPROGRAM',
        },
      },
    ],
    [
      'an invalid enum value',
      {
        ...validAff,
        generalInformation: {
          transactionType: 'dialogTransaction',
          lockStatus: 'sometimes',
        },
      },
    ],
    [
      'a dialog object missing required maintenance mode',
      {
        ...validAff,
        generalInformation: {
          transactionType: 'dialogTransaction',
          dialogTransaction: { programName: 'ZPROGRAM' },
        },
      },
    ],
    [
      'a non-numeric dialog dynpro',
      {
        ...validAff,
        generalInformation: {
          transactionType: 'dialogTransaction',
          dialogTransaction: {
            programDynnr: '01A0',
            stvMaintenanceMode: 'allowed',
          },
        },
      },
    ],
  ])('rejects %s as invalid AFF JSON', async (_label, source) => {
    const { adt } = clientDouble({ sourceBody: source });
    await expect(
      createTransactionsService(adt).getWithSource('ZTRAN_TEST'),
    ).rejects.toMatchObject({ code: 'TRAN_AFF_INVALID' });
  });

  it('preserves unknown AFF extensions while validating known fields', async () => {
    const extended = {
      ...validAff,
      userInterface: {
        uiAttributes: {
          inheritanceMode: 'active',
          webguiMode: 'supported',
        },
      },
      vendorExtension: { nested: true },
    };
    const { adt } = clientDouble({ sourceBody: extended });
    const result =
      await createTransactionsService(adt).getWithSource('ZTRAN_TEST');
    expect(result.source).toEqual(extended);
  });
});
