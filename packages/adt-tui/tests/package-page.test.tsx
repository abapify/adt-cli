import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { packagesContract } from '@abapify/adt-contracts';
import { parseResponse } from '../src/lib/parser';
import { PageRenderer } from '../src/lib/PageRenderer';
import { selectPageResult } from '../src/lib/select-page';
import type { PageResult, ParsedResponse } from '../src/lib/types';
import { matchRoute } from '../src/pages/_routes';
import { packagePage } from '../src/pages/sap/bc/adt/packages/[slug]';
import { loadPackage } from '../src/pages/sap/bc/adt/packages/[slug].loader';
import { objectEndpointForUrl } from '../src/lib/object-endpoints';

const PACKAGE_URL = '/sap/bc/adt/packages/%24tmp';
const FALLBACK_TITLE = 'DEVC Package';
const TMP_NAME = '$TMP';
const PACKAGE_TITLE = 'Package: $TMP';
const DEVC_TYPE = 'DEVC/K';
const DEVELOPMENT_PACKAGE_TYPE = 'development';
const LOCAL_SOFTWARE_COMPONENT = 'LOCAL';
const TEST_SUBPACKAGE_HREF = '/sap/bc/adt/packages/%24test_to_delete';
const ADDING_OBJECTS_FALSE = 'pak:isAddingObjectsAllowed="false"';
const ATTRIBUTES_START = '<pak:attributes';

function loadFixture(): string {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/packages/tmp.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

function pageResultFor(xml = loadFixture(), url = PACKAGE_URL): PageResult {
  const response = parseResponse(xml);
  const result = packagePage({ url, response });
  assert.ok(result, 'package page did not match the canonical v1 payload');
  return result;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30));
}

function renderPageResult(result: PageResult): ReactElement {
  return (
    <PageRenderer
      result={result}
      onNavigate={() => undefined}
      onBack={() => undefined}
    />
  );
}

async function renderFullPage(
  result: PageResult,
  rows = 50,
): Promise<{ frame: string; instance: ReturnType<typeof render> }> {
  const instance = render(renderPageResult(result));
  Object.defineProperty(instance.stdout, 'rows', {
    value: rows,
    configurable: true,
    writable: true,
  });
  instance.rerender(renderPageResult(result));
  await tick();
  return {
    frame: stripVTControlCharacters(instance.lastFrame() ?? ''),
    instance,
  };
}

function frameRowCount(frame: string): number {
  const rows = frame.split('\n').length;
  return frame.endsWith('\n') ? rows - 1 : rows;
}

interface ReplacementInput {
  xml: string;
  search: string;
  replacement: string;
}

function replaceRequired(input: ReplacementInput): string {
  const replaced = input.xml.replace(input.search, input.replacement);
  assert.notEqual(
    replaced,
    input.xml,
    `fixture did not contain ${input.search}`,
  );
  return replaced;
}

function assertFallsBackGenerically(xml: string, url = PACKAGE_URL): void {
  const response = parseResponse(xml);
  assert.equal(packagePage({ url, response }), null);
  assert.equal(selectPageResult({ url, response }).title, FALLBACK_TITLE);
}

test('canonical packagesV1 schema parses the checked-in $TMP fixture', () => {
  const parsed = packagesContract.bodySchema.parse(loadFixture());
  assert.ok('package' in parsed);
  assert.equal(parsed.package.name, TMP_NAME);
  assert.equal(parsed.package.type, DEVC_TYPE);
  assert.equal(parsed.package.attributes.packageType, DEVELOPMENT_PACKAGE_TYPE);
  assert.equal(parsed.package.attributes.isAddingObjectsAllowed, false);
  assert.equal(
    parsed.package.transport.softwareComponent?.name,
    LOCAL_SOFTWARE_COMPONENT,
  );
  assert.equal(parsed.package.subPackages.packageRef?.length, 2);
});

test('DEVC loader returns canonical typed v1 package metadata', () => {
  const object = loadPackage(loadFixture());
  assert.equal(object.name, TMP_NAME);
  assert.equal(object.type, DEVC_TYPE);
  assert.equal(object.attributes.packageType, DEVELOPMENT_PACKAGE_TYPE);
  assert.equal(
    object.transport.softwareComponent?.name,
    LOCAL_SOFTWARE_COMPONENT,
  );
  assert.equal(object.subPackages.packageRef?.[0]?.name, '$TEST_TO_DELETE');
});

test('DEVC renders typed package metadata separately from editor controls', async () => {
  const result = pageResultFor();
  assert.equal(result.title, PACKAGE_TITLE);
  assert.equal(result.subtitle, 'active');
  assert.match(result.footer ?? '', /read-only package navigation/u);

  const { frame, instance } = await renderFullPage(result, 60);
  for (const needle of [
    'Description: Temporary Objects (never transported!)',
    'Type: DEVC/K',
    'Responsible: SAP',
    'Version: active',
    'Master Language: EN',
    'Package Type: development',
    'Adding Objects Allowed: no',
    'Encapsulated: no',
    'Record Changes: no',
    'Application Component: No application component assigned',
    'Software Component: LOCAL — Local Developments (No Automatic Transport)',
    'Editor visibility/editability controls:',
    'Package Type Editable: no',
    'Encapsulation Visible: no',
    'Subpackages:',
    '$TEST_TO_DELETE',
    '$ZRAP_000',
  ]) {
    assert.ok(frame.includes(needle), `${frame} lacks ${needle}`);
  }
  assert.equal(frame.includes('Package Language Version:'), false);
  assert.equal(frame.includes('Transport Layer:\n'), false);
  instance.unmount();
});

test('DEVC renders parsed superpackage, package interfaces, and use accesses', async () => {
  let xml = replaceRequired({
    xml: loadFixture(),
    search: '<pak:superPackage />',
    replacement:
      '<pak:superPackage adtcore:uri="/sap/bc/adt/packages/zsuper" adtcore:type="DEVC/K" adtcore:name="ZSUPER" adtcore:description="Super package" /><pak:extensionAlias pak:name="ZEXT" pak:isVisible="true" pak:isEditable="false" />',
  });
  xml = replaceRequired({
    xml,
    search: '<pak:useAccesses pak:isVisible="false" />',
    replacement:
      '<pak:useAccesses pak:isVisible="true"><pak:useAccess pak:severity="warning"><pak:packageInterfaceRef adtcore:uri="/sap/bc/adt/packages/zif_access" adtcore:type="DEVC/I" adtcore:name="ZIF_ACCESS" /><pak:packageRef adtcore:uri="/sap/bc/adt/packages/zused" adtcore:type="DEVC/K" adtcore:name="ZUSED" /></pak:useAccess></pak:useAccesses>',
  });
  xml = replaceRequired({
    xml,
    search: '<pak:packageInterfaces pak:isVisible="false" />',
    replacement:
      '<pak:packageInterfaces pak:isVisible="true"><pak:packageInterfaceRef adtcore:uri="/sap/bc/adt/packages/zif_export" adtcore:type="DEVC/I" adtcore:name="ZIF_EXPORT" adtcore:description="Exported interface" /></pak:packageInterfaces>',
  });

  const { frame, instance } = await renderFullPage(pageResultFor(xml), 70);
  assert.match(frame, /Superpackage: ZSUPER — Super package/u);
  assert.match(frame, /Extension Alias: ZEXT/u);
  assert.match(frame, /Extension Alias Visible: yes/u);
  assert.match(frame, /Extension Alias Editable: no/u);
  assert.match(frame, /Package Interfaces:/u);
  assert.match(frame, /ZIF_EXPORT/u);
  assert.match(frame, /Exported interface/u);
  assert.match(frame, /Use Accesses:/u);
  assert.match(frame, /ZIF_ACCESS → ZUSED/u);
  assert.match(frame, /severity: warning/u);
  instance.unmount();
});

test('DEVC exposes deduplicated subpackage and declared hypermedia navigation only', () => {
  const duplicated = replaceRequired({
    xml: loadFixture(),
    search: '<atom:link',
    replacement:
      '<atom:link xmlns:atom="http://www.w3.org/2005/Atom" href="/sap/bc/adt/packages/%24test_to_delete" rel="self" title="Duplicate subpackage" />\n  <atom:link',
  });
  const result = pageResultFor(duplicated);
  const byLabel = new Map(result.menu.map((item) => [item.label, item.href]));

  assert.equal(
    byLabel.get('Subpackage: $TEST_TO_DELETE'),
    TEST_SUBPACKAGE_HREF,
  );
  assert.equal(
    byLabel.get('Subpackage: $ZRAP_000'),
    '/sap/bc/adt/packages/%24zrap_000',
  );
  assert.equal(
    result.menu.filter((item) => item.href === TEST_SUBPACKAGE_HREF).length,
    1,
  );
  assert.equal(
    byLabel.get('Historic versions'),
    '/sap/bc/adt/packages/%24tmp/versions',
  );
  for (const item of result.menu) {
    assert.doesNotMatch(
      item.label,
      /^(write|edit|activate|delete|create|lock)\b/iu,
    );
  }
});

test('DEVC route selection reaches the typed package page', () => {
  const route = matchRoute(PACKAGE_URL);
  assert.ok(route);
  assert.equal(route.pattern, '/sap/bc/adt/packages/:slug');
  assert.equal(objectEndpointForUrl(PACKAGE_URL)?.type, 'DEVC');
  const response = parseResponse(loadFixture());
  assert.equal(
    selectPageResult({ url: PACKAGE_URL, response }).title,
    PACKAGE_TITLE,
  );
});

test('DEVC malformed and trailing XML fall back generically', () => {
  const malformedResponse: ParsedResponse = {
    raw: '<pak:package',
    kind: 'xml',
    data: {},
    links: [],
  };
  assert.equal(
    packagePage({ url: PACKAGE_URL, response: malformedResponse }),
    null,
  );
  assert.equal(
    selectPageResult({ url: PACKAGE_URL, response: malformedResponse }).title,
    FALLBACK_TITLE,
  );
  assertFallsBackGenerically(`${loadFixture()}<junk/>`);
  assertFallsBackGenerically(`${loadFixture()}junk`);
});

test('DEVC wrong-root, wrong-namespace, packageTree, and missing-name payloads fall back generically', () => {
  const fixture = loadFixture();
  const wrongRoot =
    '<adtcore:object xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="X"/>';
  const wrongNamespace = replaceRequired({
    xml: fixture,
    search: 'xmlns:pak="http://www.sap.com/adt/packages"',
    replacement: 'xmlns:pak="urn:not-sap-packages"',
  });
  const packageTree =
    '<pak:packageTree xmlns:pak="http://www.sap.com/adt/packages" />';
  const missingName = replaceRequired({
    xml: fixture,
    search: '  adtcore:name="$TMP"\n',
    replacement: '',
  });
  for (const xml of [wrongRoot, wrongNamespace, packageTree, missingName]) {
    assertFallsBackGenerically(xml);
  }
});

test('DEVC v2-shaped payloads fall back because this slice is explicitly v1-only', () => {
  const v2 =
    '<package:adtPackage xmlns:package="http://www.sap.com/adt/pak/packages" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZV2" adtcore:type="DEVC/K" package:softwareComponent="LOCAL" package:level="development" />';
  assertFallsBackGenerically(v2);
});

test('DEVC tree control endpoint is never a typed package object named $tree', () => {
  for (const url of [
    '/sap/bc/adt/packages/$tree',
    '/sap/bc/adt/packages/%24tree',
    '/sap/bc/adt/packages/%24tree?packagename=%24tmp&type=sub',
  ]) {
    assertFallsBackGenerically(loadFixture(), url);
  }
});

test('DEVC accepts any prefix correctly bound to the canonical v1 namespace', () => {
  const alternatePrefix = replaceRequired({
    xml: loadFixture().replaceAll('pak:', 'sapkg:'),
    search: 'xmlns:pak=',
    replacement: 'xmlns:sapkg=',
  });
  assert.equal(loadPackage(alternatePrefix).name, TMP_NAME);
});

test('DEVC accepts the canonical v1 namespace as the default namespace', () => {
  const defaultNamespace = replaceRequired({
    xml: loadFixture().replaceAll('<pak:', '<').replaceAll('</pak:', '</'),
    search: '<package\n  xmlns:pak=',
    replacement:
      '<package\n  xmlns="http://www.sap.com/adt/packages"\n  xmlns:pak=',
  });
  assert.equal(loadPackage(defaultNamespace).name, TMP_NAME);
});

test('DEVC accepts valid xs:boolean lexical forms and XML whitespace collapsing', async () => {
  const xml = replaceRequired({
    xml: replaceRequired({
      xml: loadFixture(),
      search: ADDING_OBJECTS_FALSE,
      replacement: 'pak:isAddingObjectsAllowed="\t true \n"',
    }),
    search: 'pak:isEncapsulated="false"',
    replacement: 'pak:isEncapsulated="0"',
  });
  const { frame, instance } = await renderFullPage(pageResultFor(xml), 60);
  assert.match(frame, /Adding Objects Allowed: yes/u);
  assert.match(frame, /Encapsulated: no/u);
  instance.unmount();

  const lexicalNumeric = replaceRequired({
    xml: loadFixture(),
    search: 'pak:recordChanges="false"',
    replacement: 'pak:recordChanges="1"',
  });
  assert.equal(loadPackage(lexicalNumeric).attributes.recordChanges, true);
});

test('DEVC rejects invalid booleans and non-XML whitespace before coercion', () => {
  for (const replacement of [
    'pak:isAddingObjectsAllowed="invalid"',
    'pak:isAddingObjectsAllowed="yes"',
    'pak:isAddingObjectsAllowed="TRUE"',
    'pak:isAddingObjectsAllowed="\u000btrue\u000b"',
    'pak:isAddingObjectsAllowed="\u00a0true\u00a0"',
  ]) {
    assertFallsBackGenerically(
      replaceRequired({
        xml: loadFixture(),
        search: ADDING_OBJECTS_FALSE,
        replacement,
      }),
    );
  }
});

test('DEVC repeated exact boolean attributes fall back generically', () => {
  const repeated = replaceRequired({
    xml: loadFixture(),
    search: ADDING_OBJECTS_FALSE,
    replacement:
      'pak:isAddingObjectsAllowed="false" pak:isAddingObjectsAllowed="true"',
  });
  assertFallsBackGenerically(repeated);
});

test('DEVC conflicting namespace-local boolean attributes fall back generically', () => {
  const conflicting = replaceRequired({
    xml: loadFixture(),
    search: ATTRIBUTES_START,
    replacement:
      '<pak:attributes xmlns:foreign="urn:foreign" foreign:isAddingObjectsAllowed="true"',
  });
  assertFallsBackGenerically(conflicting);

  const invalidForeign = replaceRequired({
    xml: loadFixture(),
    search: ATTRIBUTES_START,
    replacement:
      '<pak:attributes xmlns:foreign="urn:foreign" foreign:recordChanges="invalid"',
  });
  assertFallsBackGenerically(invalidForeign);
});

test('DEVC invalid extension alias booleans fall back generically', () => {
  const xml = replaceRequired({
    xml: loadFixture(),
    search: '<pak:superPackage />',
    replacement:
      '<pak:superPackage /><pak:extensionAlias pak:name="ZEXT" pak:isVisible="invalid" />',
  });
  assertFallsBackGenerically(xml);
});

function subpackageRefsXml(count: number): string {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(3, '0');
    return `<pak:packageRef adtcore:type="DEVC/K" adtcore:name="ZSP${number}" adtcore:description="Subpackage description ${number}" />`;
  }).join('\n    ');
}

function longSubpackagesXml(count: number): string {
  const xml = loadFixture().replace(
    /<pak:subPackages>[\s\S]*<\/pak:subPackages>/u,
    `<pak:subPackages>\n    ${subpackageRefsXml(count)}\n  </pak:subPackages>`,
  );
  assert.notEqual(xml, loadFixture());
  return xml;
}

test('DEVC subpackage collections use the shared adaptive bounded detail window', async () => {
  const result = pageResultFor(longSubpackagesXml(50));
  assert.equal(
    result.menu.find((item) => item.label === 'Subpackage: ZSP001')?.href,
    '/sap/bc/adt/packages/ZSP001',
  );
  const { frame, instance } = await renderFullPage(result, 40);

  const windowMatch = /rows 1–(\d+) of (\d+)/u.exec(frame);
  assert.ok(windowMatch, frame);
  assert.ok(Number(windowMatch[1]) > 0, frame);
  assert.ok(Number(windowMatch[2]) > Number(windowMatch[1]), frame);
  assert.match(frame, /more rows/u);
  assert.match(frame, /Description: Temporary Objects/u);
  assert.equal(frame.includes('DEVC/K · Subpackage description 001'), false);
  assert.ok(frameRowCount(frame) <= 40, frame);

  let nextFrame = '';
  for (let page = 0; page < 12; page += 1) {
    instance.stdin.write('n');
    await tick();
    nextFrame = stripVTControlCharacters(instance.lastFrame() ?? '');
    if (nextFrame.includes('DEVC/K · Subpackage description 001')) break;
  }
  assert.match(nextFrame, /DEVC\/K · Subpackage description 001/u);
  assert.equal(nextFrame.includes('Subpackage description 050'), false);
  assert.ok(frameRowCount(nextFrame) <= 40, nextFrame);
  instance.unmount();
});

test('DEVC repeated identical subpackage shapes do not duplicate React keys', async () => {
  const repeatedRef =
    '<pak:packageRef adtcore:uri="/sap/bc/adt/packages/zdup" adtcore:type="DEVC/K" adtcore:name="ZDUP" adtcore:description="duplicate" />';
  const xml = loadFixture().replace(
    /<pak:subPackages>[\s\S]*<\/pak:subPackages>/u,
    `<pak:subPackages>\n    ${repeatedRef}\n    ${repeatedRef}\n  </pak:subPackages>`,
  );
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  };
  try {
    const result = pageResultFor(xml);
    const { frame, instance } = await renderFullPage(result, 60);
    const rows = frame.split('\n').filter((line) => line.includes('ZDUP'));
    assert.ok(rows.length >= 2, frame);
    instance.unmount();
  } finally {
    console.error = originalError;
  }
  assert.equal(
    errors.some((entry) => entry.includes('same key')),
    false,
    errors.join('\n'),
  );
});
