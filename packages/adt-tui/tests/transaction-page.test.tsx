import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import {
  validateTransactionAffV1,
  type TransactionAffV1,
  type TransactionMetadataResponse,
} from '@abapify/adt-contracts';
import { createAdtClient } from '@abapify/adt-client';
import { parseResponse } from '../src/lib/parser';
import { selectPageResult } from '../src/lib/select-page';
import type {
  PageProps,
  PageResult,
  ParsedResponse,
  VerifiedTransactionSnapshot,
} from '../src/lib/types';
import { matchRoute } from '../src/pages/_routes';
import { objectEndpointForUrl } from '../src/lib/object-endpoints';
import { transactionPage } from '../src/pages/_TransactionPage';
import {
  readVerifiedTransactionEvidence,
  transactionMetadataNameHint,
  transactionUrlMatchesObjectUri,
  verifiedTransactionSnapshotOf,
} from '../src/lib/transaction-evidence';
import { PageRenderer } from '../src/lib/PageRenderer';
import { App } from '../src/App';

const SOURCE_REL = 'http://www.sap.com/adt/relations/source';
const OBJECT_URI = '/sap/bc/adt/discovered/transactions/ztran_test';
const COLLECTION_URI = '/sap/bc/adt/discovered/transactions';

/**
 * Synthetic schema-shaped evidence only. This is not a live SAP capture.
 */
function transactionMetadataXml(name = 'ZTRAN_TEST'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Synthetic schema-shaped transaction evidence; not a live SAP capture. -->
<blue:blueSource
  xmlns:blue="http://www.sap.com/wbobj/blue"
  xmlns:adtcore="http://www.sap.com/adt/core"
  xmlns:atom="http://www.w3.org/2005/Atom"
  adtcore:name="${name}"
  adtcore:type="TRAN/T"
  adtcore:version="active"
  adtcore:description="Metadata transaction description"
  adtcore:responsible="TESTUSER"
  adtcore:masterLanguage="EN"
  adtcore:language="EN"
  adtcore:abapLanguageVersion="standard"
  adtcore:createdBy="TESTUSER"
  adtcore:createdAt="2025-01-01T12:00:00Z"
  adtcore:changedBy="TESTUSER"
  adtcore:changedAt="2025-01-01T12:00:00Z"
>
  <atom:link href="source/main" rel="${SOURCE_REL}" type="application/json" etag="202501011200000001"/>
  <atom:link href="objectstructure" rel="http://www.sap.com/adt/relations/objectstructure" title="Object Structure"/>
  <adtcore:packageRef adtcore:uri="/sap/bc/adt/packages/%24tmp" adtcore:type="DEVC/K" adtcore:name="$TMP"/>
</blue:blueSource>`;
}

function dialogAff(): TransactionAffV1 {
  return {
    formatVersion: '1',
    header: {
      description: 'AFF dialog transaction',
      originalLanguage: 'EN',
      abapLanguageVersion: 'cloudDevelopment',
    },
    generalInformation: {
      transactionType: 'dialogTransaction',
      lockStatus: 'notLocked',
      dialogTransaction: {
        programName: 'ZTRAN_PROGRAM',
        programDynnr: '0100',
        stvMaintenanceMode: 'allowed',
      },
    },
    userInterface: {
      uiAttributes: {
        inheritanceMode: 'active',
        uiClassification: 'professionalUserTransaction',
        iacServiceName: 'ZMOCK_IAC',
        pervasiveMode: 'enabled',
        webguiMode: 'supported',
        platinMode: 'notSupported',
        win32Mode: 'supported',
      },
    },
  };
}

function reportAff(): TransactionAffV1 {
  return {
    formatVersion: '1',
    header: {
      description: 'AFF report transaction',
      originalLanguage: 'DE',
    },
    generalInformation: {
      transactionType: 'reportTransaction',
      reportTransaction: {
        reportName: 'ZTRAN_REPORT',
        reportDynnr: '1000',
        reportVariantName: 'ZVARIANT',
      },
    },
  };
}

function transactionMetadata(
  overrides: Record<string, unknown> = {},
): TransactionMetadataResponse {
  return {
    blueSource: {
      name: 'ZTRAN_TEST',
      type: 'TRAN/T',
      description: 'Metadata transaction description',
      responsible: 'TESTUSER',
      version: 'active',
      masterLanguage: 'EN',
      language: 'EN',
      abapLanguageVersion: 'standard',
      createdBy: 'TESTUSER',
      createdAt: '2025-01-01T12:00:00Z',
      changedBy: 'TESTUSER',
      changedAt: '2025-01-01T12:00:00Z',
      link: [
        {
          href: 'source/main',
          rel: SOURCE_REL,
          type: 'application/json',
          etag: '202501011200000001',
        },
        {
          href: 'objectstructure',
          rel: 'http://www.sap.com/adt/relations/objectstructure',
          title: 'Object Structure',
        },
      ],
      packageRef: {
        uri: '/sap/bc/adt/packages/%24tmp',
        type: 'DEVC/K',
        name: '$TMP',
      },
      ...overrides,
    },
  } as TransactionMetadataResponse;
}

interface EvidenceInput {
  readonly source?: TransactionAffV1;
  readonly objectUri?: string;
}

function evidence(input?: EvidenceInput): VerifiedTransactionSnapshot {
  return {
    response: transactionMetadata(),
    source: input?.source ?? dialogAff(),
    collectionUri: COLLECTION_URI,
    objectUri: input?.objectUri ?? OBJECT_URI,
  };
}

function propsFor(
  url = OBJECT_URI,
  xml = transactionMetadataXml(),
  transaction?: VerifiedTransactionSnapshot,
): PageProps {
  return {
    url,
    response: parseResponse(xml),
    ...(transaction ? { transaction } : {}),
  };
}

function pageResultFor(
  transaction: VerifiedTransactionSnapshot = evidence(),
  url = OBJECT_URI,
): PageResult {
  const result = transactionPage(propsFor(url, undefined, transaction));
  assert.ok(result, 'transaction page did not match verified evidence');
  return result;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30));
}

async function renderContent(result: PageResult): Promise<string> {
  const { lastFrame, unmount } = render(result.content as ReactElement);
  await tick();
  const frame = stripVTControlCharacters(lastFrame() ?? '');
  unmount();
  return frame;
}

function unsupportedEvidence(
  transactionType:
    'ooTransaction' | 'parameterTransaction' | 'variantTransaction',
): VerifiedTransactionSnapshot {
  return evidence({
    source: {
      formatVersion: '1',
      header: { description: 'Unsupported family', originalLanguage: 'EN' },
      generalInformation: { transactionType },
    },
  });
}

test('transaction metadata hint accepts only a canonical TRAN/T blueSource root', () => {
  assert.equal(
    transactionMetadataNameHint(transactionMetadataXml()),
    'ZTRAN_TEST',
  );

  const wrongType = transactionMetadataXml().replace(
    'adtcore:type="TRAN/T"',
    'adtcore:type="TABL/DT"',
  );
  const missingName = transactionMetadataXml().replace(
    /adtcore:name="ZTRAN_TEST"\n\s+/u,
    '',
  );
  const wrongRoot =
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZTRAN_TEST" adtcore:type="TRAN/T"/>';
  const malformed =
    '<blue:blueSource xmlns:blue="http://www.sap.com/wbobj/blue"';

  for (const xml of [wrongType, missingName, wrongRoot, malformed, 'not xml']) {
    assert.equal(transactionMetadataNameHint(xml), undefined);
  }
});

test('transaction metadata hint resolves ADT core attributes by namespace URI across aliases', () => {
  const aliased = transactionMetadataXml().replace(
    'xmlns:adtcore="http://www.sap.com/adt/core"',
    'xmlns:unused="http://www.sap.com/adt/core"\n  xmlns:adtcore="http://www.sap.com/adt/core"',
  );

  assert.equal(transactionMetadataNameHint(aliased), 'ZTRAN_TEST');
});

test('transaction object URI matching preserves namespace encoding and rejects control paths', () => {
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: '/sap/bc/adt/discovered/transactions/%2Fzns%2Ftran',
      objectUri: '/sap/bc/adt/discovered/transactions/%2Fzns%2Ftran',
    }),
    true,
  );
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: '/sap/bc/adt/discovered/transactions/ZTRAN_TEST',
      objectUri: OBJECT_URI,
    }),
    true,
  );
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: `${OBJECT_URI}/source/main`,
      objectUri: OBJECT_URI,
    }),
    false,
  );
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: `${OBJECT_URI}?version=active`,
      objectUri: OBJECT_URI,
    }),
    false,
  );
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: `${OBJECT_URI}#fragment`,
      objectUri: OBJECT_URI,
    }),
    false,
  );
  for (const suffix of ['?', '#']) {
    assert.equal(
      transactionUrlMatchesObjectUri({
        url: `${OBJECT_URI}${suffix}`,
        objectUri: OBJECT_URI,
      }),
      false,
    );
  }
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: '/sap/bc/adt/discovered/transactions/other_transaction',
      objectUri: OBJECT_URI,
    }),
    false,
  );
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: '/sap/bc/adt/discovered/transactions/%ZZ',
      objectUri: OBJECT_URI,
    }),
    false,
  );
  assert.equal(
    transactionUrlMatchesObjectUri({
      url: '/sap/bc/adt/discovered/transactions/%2fzns%2ftran',
      objectUri: '/sap/bc/adt/discovered/transactions/%2Fzns%2Ftran',
    }),
    true,
  );
});

test('control-like transaction names match only the object resource itself', () => {
  for (const controlName of ['source', 'validation']) {
    const object = `/sap/bc/adt/discovered/transactions/${controlName}`;
    assert.equal(
      transactionUrlMatchesObjectUri({ url: object, objectUri: object }),
      true,
    );
    assert.equal(
      transactionUrlMatchesObjectUri({
        url: `${object}/main`,
        objectUri: object,
      }),
      false,
    );
    assert.equal(
      transactionUrlMatchesObjectUri({
        url: `${object}/source/main`,
        objectUri: object,
      }),
      false,
    );
    assert.equal(
      transactionUrlMatchesObjectUri({
        url: `${object}/validation`,
        objectUri: object,
      }),
      false,
    );
  }
});

test('namespaced transaction evidence activates only through one encoded object segment', () => {
  const objectUri = '/sap/bc/adt/discovered/transactions/%2Fzns%2Ftran';
  const namespaced = {
    ...evidence(),
    response: transactionMetadata({ name: '/ZNS/TRAN' }),
    objectUri,
  };
  const encodedProps = propsFor(
    objectUri,
    transactionMetadataXml('/ZNS/TRAN'),
    namespaced,
  );
  assert.equal(transactionPage(encodedProps)?.title, 'Transaction: /ZNS/TRAN');

  const unencodedPathProps = propsFor(
    '/sap/bc/adt/discovered/transactions/%2Fzns/tran',
    transactionMetadataXml('/ZNS/TRAN'),
    namespaced,
  );
  assert.equal(transactionPage(unencodedPathProps), null);
});

test('verified evidence reader uses metadata only as a hint and returns service evidence on exact identity', async () => {
  let requestedName: string | undefined;
  const readVerifiedTransaction = async (name: string) => {
    requestedName = name;
    return evidence();
  };

  const result = await readVerifiedTransactionEvidence({
    url: OBJECT_URI,
    xml: transactionMetadataXml(),
    readVerifiedTransaction,
  });

  assert.equal(requestedName, 'ZTRAN_TEST');
  assert.equal(result?.objectUri, OBJECT_URI);
  assert.equal(
    result?.source.generalInformation.transactionType,
    'dialogTransaction',
  );
});

test('verified evidence reader fails closed without a port, on port errors, and on identity mismatch', async () => {
  assert.equal(
    await readVerifiedTransactionEvidence({
      url: OBJECT_URI,
      xml: transactionMetadataXml(),
      readVerifiedTransaction: undefined,
    }),
    undefined,
  );
  assert.equal(
    await readVerifiedTransactionEvidence({
      url: OBJECT_URI,
      xml: transactionMetadataXml(),
      readVerifiedTransaction: async () => {
        throw new Error('TRAN_SNAPSHOT_MISMATCH');
      },
    }),
    undefined,
  );
  assert.equal(
    await readVerifiedTransactionEvidence({
      url: `${OBJECT_URI}/source/main`,
      xml: transactionMetadataXml(),
      readVerifiedTransaction: async () => evidence(),
    }),
    undefined,
  );
  assert.equal(
    await readVerifiedTransactionEvidence({
      url: OBJECT_URI,
      xml: transactionMetadataXml('ZOTHER'),
      readVerifiedTransaction: async () => evidence(),
    }),
    undefined,
  );
});

test('verified evidence reader bounds the optional service wait without dropping fast evidence', async () => {
  const slow = await readVerifiedTransactionEvidence({
    url: OBJECT_URI,
    xml: transactionMetadataXml(),
    timeoutMs: 5,
    readVerifiedTransaction: () =>
      new Promise((resolve) => setTimeout(() => resolve(evidence()), 50)),
  });
  assert.equal(slow, undefined);

  const fast = await readVerifiedTransactionEvidence({
    url: OBJECT_URI,
    xml: transactionMetadataXml(),
    timeoutMs: 100,
    readVerifiedTransaction: async () => evidence(),
  });
  assert.equal(fast?.objectUri, OBJECT_URI);
});

test('dialog transaction renders validated metadata, AFF fields, UI attributes, and narrow trust language', async () => {
  const result = pageResultFor();
  assert.equal(result.title, 'Transaction: ZTRAN_TEST');
  assert.equal(result.subtitle, 'active');
  assert.match(result.footer ?? '', /read-only transaction/u);
  assert.match(result.footer ?? '', /dialog\/report AFF/u);
  assert.doesNotMatch(result.footer ?? '', /atomic/iu);

  const frame = await renderContent(result);
  for (const needle of [
    'Description: Metadata transaction description',
    'Type: TRAN/T',
    'Package: $TMP',
    'Responsible: TESTUSER',
    'Version: active',
    'AFF Description: AFF dialog transaction',
    'AFF Original Language: EN',
    'AFF ABAP Language: cloudDevelopment',
    'Transaction Family: dialogTransaction',
    'Lock Status: notLocked',
    'Dialog Program: ZTRAN_PROGRAM',
    'Dialog Dynpro: 0100',
    'Maintenance Mode: allowed',
    'UI Inheritance: active',
    'UI Classification: professionalUserTransaction',
    'IAC Service: ZMOCK_IAC',
    'Pervasive Mode: enabled',
    'WebGUI Mode: supported',
    'Platin Mode: notSupported',
    'Win32 Mode: supported',
    'service consistency-checked metadata/AFF evidence',
  ]) {
    assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
  }
  assert.equal(frame.includes('atomicity'), false);
});

test('dialog transaction exposes declared links without write actions', () => {
  const result = pageResultFor();
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(byLabel.get('Package: $TMP'), '/sap/bc/adt/packages/%24tmp');
  assert.equal(byLabel.get('source'), `${OBJECT_URI}/source/main`);
  assert.equal(
    byLabel.get('Object Structure'),
    `${OBJECT_URI}/objectstructure`,
  );
  for (const item of result.menu) {
    assert.ok(item.key.length > 0);
    assert.doesNotMatch(
      item.label,
      /write|edit|activate|delete|create|lock|unlock/iu,
    );
  }
});

test('report transaction renders report target fields', async () => {
  const result = pageResultFor(evidence({ source: reportAff() }));
  const frame = await renderContent(result);
  for (const needle of [
    'AFF Description: AFF report transaction',
    'AFF Original Language: DE',
    'Transaction Family: reportTransaction',
    'Report: ZTRAN_REPORT',
    'Report Dynpro: 1000',
    'Report Variant: ZVARIANT',
  ]) {
    assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
  }
  assert.equal(frame.includes('Dialog Program:'), false);
});

test('optional AFF fields are omitted rather than invented', async () => {
  const sparse: TransactionAffV1 = {
    formatVersion: '1',
    header: { description: 'Sparse dialog', originalLanguage: 'EN' },
    generalInformation: {
      transactionType: 'dialogTransaction',
    },
  };
  const frame = await renderContent(
    pageResultFor(evidence({ source: sparse })),
  );
  assert.match(frame, /AFF Description: Sparse dialog/u);
  assert.equal(frame.includes('Dialog Program:'), false);
  assert.equal(frame.includes('UI Classification:'), false);
});

test('upstream AFF parameter example validates but still falls back generically', () => {
  const upstreamJson = JSON.parse(
    readFileSync(
      new URL(
        '../../adt-fixtures/src/fixtures/transactions/z_aff_example_tran.tran.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ) as unknown;
  const upstreamAff = validateTransactionAffV1(upstreamJson);
  assert.equal(
    upstreamAff.generalInformation.transactionType,
    'parameterTransaction',
  );

  const props = propsFor(
    OBJECT_URI,
    transactionMetadataXml(),
    evidence({ source: upstreamAff }),
  );
  assert.equal(transactionPage(props), null);
  assert.equal(selectPageResult(props).title, 'blue:blueSource');
});

test('unsupported OO, parameter, and variant families fall back generically', () => {
  for (const family of [
    'ooTransaction',
    'parameterTransaction',
    'variantTransaction',
  ] as const) {
    const unsupported = unsupportedEvidence(family);
    const props = propsFor(OBJECT_URI, undefined, unsupported);
    assert.equal(transactionPage(props), null, `${family} rendered typed`);
    assert.equal(selectPageResult(props).title, 'blue:blueSource');
  }
});

test('invalid AFF shape and invalid enum values do not render as typed evidence', () => {
  const missingHeader = evidence({ source: dialogAff() });
  const invalidMissingHeader = {
    ...missingHeader,
    source: {
      ...dialogAff(),
      header: { originalLanguage: 'EN' },
    },
  } as unknown as VerifiedTransactionSnapshot;
  assert.equal(
    transactionPage(propsFor(OBJECT_URI, undefined, invalidMissingHeader)),
    null,
  );

  const invalidEnum = {
    ...evidence({ source: dialogAff() }),
    source: {
      ...dialogAff(),
      generalInformation: {
        ...dialogAff().generalInformation,
        transactionType: 'unknownTransaction',
      },
    },
  } as unknown as VerifiedTransactionSnapshot;
  assert.equal(
    transactionPage(propsFor(OBJECT_URI, undefined, invalidEnum)),
    null,
  );

  const invalidMissingMaintenanceMode = {
    ...evidence({ source: dialogAff() }),
    source: {
      ...dialogAff(),
      generalInformation: {
        ...dialogAff().generalInformation,
        dialogTransaction: { programName: 'ZTRAN_PROGRAM' },
      },
    },
  } as unknown as VerifiedTransactionSnapshot;
  assert.equal(
    transactionPage(
      propsFor(OBJECT_URI, undefined, invalidMissingMaintenanceMode),
    ),
    null,
  );
});

test('wrong metadata type, missing name, malformed raw XML, and wrong root fall back generically', () => {
  const wrongTypeEvidence = {
    ...evidence(),
    response: transactionMetadata({ type: 'TABL/DT' }),
  };
  assert.equal(
    transactionPage(propsFor(OBJECT_URI, undefined, wrongTypeEvidence)),
    null,
  );

  const missingNameEvidence = {
    ...evidence(),
    response: transactionMetadata({ name: '' }),
  };
  assert.equal(
    transactionPage(propsFor(OBJECT_URI, undefined, missingNameEvidence)),
    null,
  );

  for (const overrides of [
    { responsible: 42 },
    { link: {} },
    { link: [{ href: '' }] },
    { packageRef: { uri: 42 } },
  ]) {
    const malformedMetadataEvidence = {
      ...evidence(),
      response: transactionMetadata(overrides),
    };
    assert.equal(
      verifiedTransactionSnapshotOf(malformedMetadataEvidence),
      undefined,
    );
  }

  for (const linkOverrides of [
    { link: [] },
    {
      link: [
        {
          href: 'source/main',
          rel: SOURCE_REL,
          type: 'application/json',
        },
      ],
    },
  ]) {
    const missingSourceEvidence = {
      ...evidence(),
      response: transactionMetadata(linkOverrides),
    };
    assert.equal(
      verifiedTransactionSnapshotOf(missingSourceEvidence),
      undefined,
      'snapshot without complete source consistency link was accepted',
    );
  }

  const malformedResponse: ParsedResponse = {
    raw: '<blue:blueSource xmlns:blue="http://www.sap.com/wbobj/blue"',
    kind: 'xml',
    data: {},
    links: [],
  };
  const malformedProps: PageProps = {
    url: OBJECT_URI,
    response: malformedResponse,
    transaction: evidence(),
  };
  assert.equal(transactionPage(malformedProps), null);
  assert.notEqual(
    selectPageResult(malformedProps).title,
    'Transaction: ZTRAN_TEST',
  );

  const wrongRootProps = propsFor(
    OBJECT_URI,
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core"/>',
    evidence(),
  );
  assert.equal(transactionPage(wrongRootProps), null);
  assert.notEqual(
    selectPageResult(wrongRootProps).title,
    'Transaction: ZTRAN_TEST',
  );
});

test('selection renders typed evidence without adding a static generated transaction route', () => {
  const props = propsFor(OBJECT_URI, undefined, evidence());
  assert.equal(selectPageResult(props).title, 'Transaction: ZTRAN_TEST');
  assert.equal(matchRoute(OBJECT_URI), null);

  const staticProjection = '/sap/bc/adt/transactions/ztran_test';
  assert.equal(matchRoute(staticProjection), null);
  assert.equal(objectEndpointForUrl(staticProjection)?.type, 'TRAN');
  assert.equal(
    selectPageResult(propsFor(staticProjection)).title,
    'TRAN Transaction',
  );
});

test('missing verification evidence and consistency failure retain generic raw fallback', async () => {
  const props = propsFor(OBJECT_URI);
  assert.equal(selectPageResult(props).title, 'blue:blueSource');

  const evidenceAfterFailure = await readVerifiedTransactionEvidence({
    url: OBJECT_URI,
    xml: transactionMetadataXml(),
    readVerifiedTransaction: async () => {
      throw new Error('missing source response etag');
    },
  });
  assert.equal(evidenceAfterFailure, undefined);
  assert.equal(selectPageResult(props).title, 'blue:blueSource');
});

test('real client getWithSource result satisfies the TUI evidence boundary', async () => {
  const etag = '202501011200000001';
  const discoveryXml = `<?xml version="1.0" encoding="UTF-8"?>
    <app:service xmlns:app="http://www.w3.org/2007/app" xmlns:atom="http://www.w3.org/2005/Atom">
      <app:workspace>
        <app:collection href="/sap/bc/adt/discovered/transactions/">
          <atom:category scheme="http://www.sap.com/wbobj/trant" term="trant"/>
        </app:collection>
      </app:workspace>
    </app:service>`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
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
      return new Response(transactionMetadataXml(), {
        headers: { 'content-type': 'application/vnd.sap.adt.blues.v2+xml' },
      });
    }
    if (
      url ===
      'https://sap.example.test/sap/bc/adt/discovered/transactions/ztran_test/source/main?sap-client=100'
    ) {
      return new Response(JSON.stringify(dialogAff()), {
        headers: { 'content-type': 'application/json', etag },
      });
    }
    throw new Error(`Unexpected mocked SAP URL: ${url}`);
  };

  try {
    const client = createAdtClient({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
      client: '100',
    });
    const serviceResult =
      await client.services.transactions.getWithSource('ZTRAN_TEST');
    const snapshot = verifiedTransactionSnapshotOf(serviceResult);
    assert.ok(snapshot, 'real service result did not satisfy evidence shape');
    assert.equal(snapshot.objectUri, OBJECT_URI);

    const result = transactionPage(propsFor(OBJECT_URI, undefined, snapshot));
    assert.ok(result, 'real service result did not render the typed page');
    assert.equal(result.title, 'Transaction: ZTRAN_TEST');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('App navigation wires verified transaction evidence into typed rendering', async () => {
  let requestedName: string | undefined;
  const instance = render(
    <App
      startUrl={OBJECT_URI}
      fetch={async () => transactionMetadataXml()}
      readVerifiedTransaction={async (name) => {
        requestedName = name;
        return evidence();
      }}
    />,
  );
  await tick();

  const frame = stripVTControlCharacters(instance.lastFrame() ?? '');
  assert.equal(requestedName, 'ZTRAN_TEST');
  assert.match(frame, /Transaction: ZTRAN_TEST/u);
  assert.match(frame, /AFF dialog transaction/u);
  instance.unmount();
});

test('transaction detail rows use the shared adaptive bounded window in a small terminal', async () => {
  const result = pageResultFor();
  const renderTree = (): ReactElement => (
    <PageRenderer
      result={result}
      onNavigate={() => undefined}
      onBack={() => undefined}
    />
  );
  const instance = render(renderTree());
  Object.defineProperty(instance.stdout, 'rows', {
    value: 24,
    configurable: true,
    writable: true,
  });
  instance.rerender(renderTree());
  await tick();

  const frame = stripVTControlCharacters(instance.lastFrame() ?? '');
  assert.match(frame, /more rows/u);
  assert.match(frame, /rows \d+–\d+ of \d+/u);
  instance.unmount();
});
