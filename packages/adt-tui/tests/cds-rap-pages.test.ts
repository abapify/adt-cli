import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { parseResponse } from '../src/lib/parser';
import { resolveAdtHref } from '../src/lib/resolve-href';
import { selectPageResult } from '../src/lib/select-page';
import type { PageComponent } from '../src/lib/types';
import { matchRoute } from '../src/pages/_routes';
import { ddlSourcePage } from '../src/pages/sap/bc/adt/ddic/ddl/sources/[slug]';
import { dclSourcePage } from '../src/pages/sap/bc/adt/acm/dcl/sources/[slug]';
import { srvdSourcePage } from '../src/pages/sap/bc/adt/ddic/srvd/sources/[slug]';
import { behaviorDefinitionPage } from '../src/pages/sap/bc/adt/bo/behaviordefinitions/[slug]';

interface CdsRapCase {
  type: string;
  url: string;
  slug: string;
  fixture: string;
  page: PageComponent;
  title: string;
  objectName: string;
  fallbackTitle: string;
  packageLabel: string;
  packageHref: string;
  sourceHref: string;
  footerNeedle: string;
  metadataNeedles: string[];
}

const cases: CdsRapCase[] = [
  {
    type: 'DDLS',
    url: '/sap/bc/adt/ddic/ddl/sources/z_aff_ddls',
    slug: 'z_aff_ddls',
    fixture: 'ddic/ddl/source.xml',
    page: ddlSourcePage,
    title: 'DDL Source: Z_AFF_DDLS',
    objectName: 'Z_AFF_DDLS',
    fallbackTitle: 'DDLS DDL Source',
    packageLabel: 'Package: Z_AFF',
    packageHref: '/sap/bc/adt/packages/z_aff',
    sourceHref: '/sap/bc/adt/ddic/ddl/sources/z_aff_ddls/source/main',
    footerNeedle: 'read-only DDL source navigation',
    metadataNeedles: [
      'Description: Sanitized DDLS fixture',
      'Type: DDLS/DF',
      'Package: Z_AFF',
      'Source Origin: abapDevelopmentTools',
      'Source Type: viewEntity',
    ],
  },
  {
    type: 'DCLS',
    url: '/sap/bc/adt/acm/dcl/sources/z_aff_dcls',
    slug: 'z_aff_dcls',
    fixture: 'ddic/dcl/source.xml',
    page: dclSourcePage,
    title: 'DCL Source: Z_AFF_DCLS',
    objectName: 'Z_AFF_DCLS',
    fallbackTitle: 'DCLS DCL Source',
    packageLabel: 'Package: Z_AFF',
    packageHref: '/sap/bc/adt/packages/z_aff',
    sourceHref: '/sap/bc/adt/acm/dcl/sources/z_aff_dcls/source/main',
    footerNeedle: 'read-only DCL source navigation',
    metadataNeedles: [
      'Description: Sanitized DCLS fixture',
      'Type: DCLS/DL',
      'Package: Z_AFF',
    ],
  },
  {
    type: 'SRVD',
    url: '/sap/bc/adt/ddic/srvd/sources/zui_mock_srvd',
    slug: 'zui_mock_srvd',
    fixture: 'ddic/srvd/single.xml',
    page: srvdSourcePage,
    title: 'Service Definition: ZUI_MOCK_SRVD',
    objectName: 'ZUI_MOCK_SRVD',
    fallbackTitle: 'SRVD Service Definition',
    packageLabel: 'Package: Z_AFF',
    packageHref: '/sap/bc/adt/packages/z_aff',
    sourceHref: '/sap/bc/adt/ddic/srvd/sources/zui_mock_srvd/source/main',
    footerNeedle: 'read-only service definition navigation',
    metadataNeedles: [
      'Description: Sanitized SRVD fixture',
      'Type: SRVD/SRV',
      'Package: Z_AFF',
      'Source Origin: abapDevelopmentTools',
      'Source Type: definition',
    ],
  },
  {
    type: 'BDEF',
    url: '/sap/bc/adt/bo/behaviordefinitions/zmock_bdef',
    slug: 'zmock_bdef',
    fixture: 'bo/bdef/single.xml',
    page: behaviorDefinitionPage,
    title: 'Behavior Definition: ZMOCK_BDEF',
    objectName: 'ZMOCK_BDEF',
    fallbackTitle: 'BDEF Behavior Definition',
    packageLabel: 'Package: $TMP',
    packageHref: '/sap/bc/adt/packages/%24tmp',
    sourceHref: '/sap/bc/adt/bo/behaviordefinitions/zmock_bdef/source/main',
    footerNeedle: 'read-only behavior definition navigation',
    metadataNeedles: [
      'Description: Mock RAP behavior definition',
      'Type: BDEF/BDO',
      'Package: $TMP',
    ],
  },
];

function loadFixture(path: string): string {
  return readFileSync(
    fileURLToPath(
      new URL(`../../adt-fixtures/src/fixtures/${path}`, import.meta.url),
    ),
    'utf8',
  );
}

function pageResultFor(
  testCase: CdsRapCase,
  xml = loadFixture(testCase.fixture),
) {
  const response = parseResponse(xml);
  const result = testCase.page({ url: testCase.url, response });
  assert.ok(result, `${testCase.type} page did not match its fixture`);
  return result;
}

test('resolves collection-relative object hypermedia without slug duplication', () => {
  assert.equal(
    resolveAdtHref(cases[0].url, './z_aff_ddls/source/main'),
    cases[0].sourceHref,
  );
  assert.equal(
    resolveAdtHref(
      '/sap/bc/adt/ddic/ddl/sources/Z_AFF_DDLS',
      './z_aff_ddls/source/main',
    ),
    cases[0].sourceHref,
  );
  assert.equal(
    resolveAdtHref(
      '/sap/bc/adt/oo/classes/zcl_example',
      'includes/definitions',
    ),
    '/sap/bc/adt/oo/classes/zcl_example/includes/definitions',
  );
  assert.equal(
    resolveAdtHref('/sap/bc/adt/oo/classes/zcl_example', 'objectstructure'),
    '/sap/bc/adt/oo/classes/zcl_example/objectstructure',
  );
  assert.equal(
    resolveAdtHref(cases[3].url, 'source/main'),
    cases[3].sourceHref,
  );
});

test('DDLS accepts the schema-supported v2 source root alias', () => {
  const xml = loadFixture(cases[0].fixture).replace(
    /ddl:ddlSource/gu,
    'ddl:source',
  );
  assert.equal(pageResultFor(cases[0], xml).title, cases[0].title);
});

test('BDEF accepts xs:boolean lexical one and zero', () => {
  const xml = loadFixture(cases[3].fixture)
    .replace(
      'abapsource:fixPointArithmetic="true"',
      'abapsource:fixPointArithmetic="1"',
    )
    .replace(
      'abapsource:activeUnicodeCheck="true"',
      'abapsource:activeUnicodeCheck="0"',
    );
  assert.equal(pageResultFor(cases[3], xml).title, cases[3].title);
});

test('DDLS collection-relative hypermedia stays deduplicated for uppercase object URLs', () => {
  const url = '/sap/bc/adt/ddic/ddl/sources/Z_AFF_DDLS';
  const response = parseResponse(loadFixture(cases[0].fixture));
  const result = cases[0].page({ url, response });
  assert.ok(result);
  assert.equal(
    result.menu.filter((item) => item.href === cases[0].sourceHref).length,
    1,
  );
  assert.equal(
    result.menu.some((item) => item.href?.includes('Z_AFF_DDLS/z_aff_ddls/')),
    false,
  );
});

for (const testCase of cases) {
  test(`${testCase.type} renders typed metadata from the real XML fixture`, async () => {
    const result = pageResultFor(testCase);
    assert.equal(result.title, testCase.title);
    assert.equal(result.subtitle, 'active');
    assert.ok(
      result.footer?.includes(testCase.footerNeedle),
      `${result.footer ?? 'missing footer'} lacks ${testCase.footerNeedle}`,
    );

    const { lastFrame, unmount } = render(result.content as ReactElement);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const frame = stripVTControlCharacters(lastFrame() ?? '');
    for (const needle of testCase.metadataNeedles) {
      assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
    }
    assert.match(frame, /Fixed Point Arithmetic: (yes|no)/);
    assert.match(frame, /Active Unicode Check: (yes|no)/);
    unmount();
  });

  test(`${testCase.type} exposes truthful deduplicated source and package navigation`, () => {
    const result = pageResultFor(testCase);
    const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

    assert.equal(byLabel.get('Source: main'), testCase.sourceHref);
    assert.equal(byLabel.get(testCase.packageLabel), testCase.packageHref);
    assert.equal(byLabel.get('Object Structure'), undefined);
    assert.equal(
      result.menu.filter((item) => item.href === testCase.sourceHref).length,
      1,
    );
    for (const item of result.menu) {
      assert.equal(
        item.href?.includes(`${testCase.slug}/${testCase.slug}/`) ?? false,
        false,
        `duplicated object slug in ${item.href ?? 'back'}`,
      );
    }
  });

  test(`${testCase.type} route selects the typed page`, () => {
    const route = matchRoute(testCase.url);
    assert.ok(route);
    assert.match(route.pattern, /:slug$/u);
    const response = parseResponse(loadFixture(testCase.fixture));
    assert.equal(
      selectPageResult({ url: testCase.url, response }).title,
      testCase.title,
    );
  });

  test(`${testCase.type} malformed and missing-name payloads fall back generically`, () => {
    const wrongRoot = parseResponse(
      '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>',
    );
    assert.equal(
      testCase.page({ url: testCase.url, response: wrongRoot }),
      null,
    );
    assert.equal(
      selectPageResult({ url: testCase.url, response: wrongRoot }).title,
      testCase.fallbackTitle,
    );

    const fixture = loadFixture(testCase.fixture);
    const missingName = parseResponse(
      fixture.replace(` adtcore:name="${testCase.objectName}"`, ''),
    );
    assert.equal(
      testCase.page({ url: testCase.url, response: missingName }),
      null,
    );
    assert.equal(
      selectPageResult({ url: testCase.url, response: missingName }).title,
      testCase.fallbackTitle,
    );

    const invalidBoolean = parseResponse(
      fixture.replace(
        /abapsource:fixPointArithmetic="[^"]+"/u,
        'abapsource:fixPointArithmetic="invalid"',
      ),
    );
    assert.equal(
      testCase.page({ url: testCase.url, response: invalidBoolean }),
      null,
    );
    assert.equal(
      selectPageResult({ url: testCase.url, response: invalidBoolean }).title,
      testCase.fallbackTitle,
    );
  });
}
