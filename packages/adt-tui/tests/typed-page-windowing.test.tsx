import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripVTControlCharacters } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { parseResponse } from '../src/lib/parser';
import { App } from '../src/App';
import { PageRenderer } from '../src/lib/PageRenderer';
import type { PageResult } from '../src/lib/types';
import { messageClassPage } from '../src/pages/sap/bc/adt/messageclass/[slug]';
import { domainPage } from '../src/pages/sap/bc/adt/ddic/domains/[slug]';
import { genericPage } from '../src/pages/GenericPage';
import { TextPreview } from '../src/pages/_TextPreview';

const messageClassUrl = '/sap/bc/adt/messageclass/ztest_messages';

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

function loadMessageClassXml() {
  return readFileSync(
    fileURLToPath(
      new URL(
        '../../adt-fixtures/src/fixtures/messageclass/single.xml',
        import.meta.url,
      ),
    ),
    'utf8',
  );
}

/**
 * Build a long message-class document by cloning the real fixture's
 * message-row shape with synthetic message numbers.
 */
function buildLongMessageClassXml(messageCount: number): string {
  const template = loadMessageClassXml();
  const rowMatch = template.match(/<mc:messages[^/]*\/>/);
  if (!rowMatch) throw new Error('fixture has no message row');
  const rows = Array.from({ length: messageCount }, (_, index) => {
    const msgno = String(index + 1).padStart(3, '0');
    return rowMatch[0]
      .replace('mc:msgno="001"', `mc:msgno="${msgno}"`)
      .replace('mc:msgtext="Test message"', `mc:msgtext="Message ${msgno}"`);
  }).join('\n  ');
  return template.replace(
    /<mc:messages[^/]*\/>\n\s{2}<mc:messages[^/]*\/>/,
    rows,
  );
}

function visibleMessageRows(frame: string): number {
  return frame
    .split('\n')
    .filter((line) => /^\s*\d{3}: Message\s\d{3}/.test(line)).length;
}

function frameRowCount(frame: string): number {
  const rows = frame.split('\n').length;
  return frame.endsWith('\n') ? rows - 1 : rows;
}

type InkInstance = ReturnType<typeof render>;

/**
 * ink-testing-library creates its rows-less fake stdout and performs the
 * initial render before returning it. Inject rows afterwards, then rerender;
 * the first fallback render is simply superseded for these adaptive tests.
 */
function setStdoutRows(instance: InkInstance, rows: number): void {
  Object.defineProperty(instance.stdout, 'rows', {
    value: rows,
    configurable: true,
    writable: true,
  });
}

function rerenderWithRows(
  instance: InkInstance,
  rows: number,
  tree: ReactElement,
): void {
  setStdoutRows(instance, rows);
  instance.rerender(tree);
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

test('MSAG page bounds long message lists and shows hidden-row evidence', async () => {
  const xml = buildLongMessageClassXml(50);
  const response = parseResponse(xml);
  const result = messageClassPage({ url: messageClassUrl, response });
  assert.ok(result, 'page should match the synthesized document');

  const { lastFrame, stdin, unmount } = render(result.content as ReactElement);
  await tick();

  let frame = lastFrame() ?? '';
  assert.equal(visibleMessageRows(frame), 20);
  assert.match(frame, /↓ 30 more rows/);
  assert.match(frame, /rows 1–20 of 50/);
  // metadata stays visible outside the window
  assert.match(frame, /Description:/);

  stdin.write('n');
  await tick();
  frame = lastFrame() ?? '';
  assert.match(frame, /↑ 20 more rows/);
  assert.match(frame, /rows 21–40 of 50/);
  assert.equal(visibleMessageRows(frame), 20);
  unmount();
});

test('MSAG window state resets when the object URL changes', async () => {
  const response = parseResponse(buildLongMessageClassXml(50));
  const contentFor = (url: string): ReactElement => {
    const result = messageClassPage({ url, response });
    assert.ok(result);
    return result.content as ReactElement;
  };
  const firstUrl = `${messageClassUrl}_first`;
  const secondUrl = `${messageClassUrl}_second`;

  const { lastFrame, stdin, rerender, unmount } = render(contentFor(firstUrl));
  await tick();

  stdin.write('n');
  await tick();
  assert.match(lastFrame() ?? '', /rows 21–40 of 50/);

  rerender(contentFor(secondUrl));
  await tick();
  assert.match(lastFrame() ?? '', /rows 1–20 of 50/);

  rerender(contentFor(firstUrl));
  await tick();
  assert.match(lastFrame() ?? '', /rows 1–20 of 50/);
  unmount();
});

test('MSAG page with few messages renders all rows without indicators', async () => {
  const response = parseResponse(loadMessageClassXml());
  const result = messageClassPage({ url: messageClassUrl, response });
  assert.ok(result);

  const { lastFrame, unmount } = render(result.content as ReactElement);
  await tick();
  const frame = lastFrame() ?? '';
  assert.match(frame, /001: Test message/);
  assert.doesNotMatch(frame, /more rows/);
  unmount();
});

test('MSAG page adapts below the fallback inside the full PageRenderer frame', async () => {
  const response = parseResponse(buildLongMessageClassXml(50));
  const result = messageClassPage({ url: messageClassUrl, response });
  assert.ok(result);

  const instance = render(renderPageResult(result));
  rerenderWithRows(instance, 24, renderPageResult(result));
  await tick();

  // frame/menu reserve is 11 rows; MSAG metadata/heading plus worst-case
  // window chrome reserve 10 rows, leaving 3 rows in a 24-row terminal.
  let frame = instance.lastFrame() ?? '';
  assert.equal(visibleMessageRows(frame), 3);
  assert.match(frame, /rows 1–3 of 50/);
  assert.match(frame, /↓ 47 more rows/);
  assert.ok(frameRowCount(frame) <= 24);

  instance.stdin.write('n');
  await tick();
  frame = instance.lastFrame() ?? '';
  assert.equal(visibleMessageRows(frame), 3);
  assert.match(frame, /↑ 3 more rows/);
  assert.match(frame, /rows 4–6 of 50/);
  assert.match(frame, /↓ 44 more rows/);
  assert.ok(frameRowCount(frame) <= 24);
  instance.unmount();
});

function schemaValidDomainWindowXml(fixValueCount: number): string {
  const fixValues = Array.from({ length: fixValueCount }, (_, index) => {
    const position = index + 1;
    return `<doma:fixValue><doma:position>${position}</doma:position><doma:low>V${position}</doma:low><doma:high></doma:high><doma:text>Value ${position}</doma:text></doma:fixValue>`;
  }).join('');
  return `<doma:domain xmlns:doma="http://www.sap.com/dictionary/domain" xmlns:adtcore="http://www.sap.com/adt/core" adtcore:name="ZDOM_WINDOW" adtcore:type="DOMA/DD" adtcore:version="active" adtcore:description="Schema-shaped window fixture">
  <doma:content>
    <doma:typeInformation><doma:datatype>CHAR</doma:datatype><doma:length>10</doma:length><doma:decimals>0</doma:decimals></doma:typeInformation>
    <doma:outputInformation><doma:length>10</doma:length><doma:style>normal</doma:style><doma:conversionExit>ALPHA</doma:conversionExit><doma:signExists>false</doma:signExists><doma:lowercase>false</doma:lowercase><doma:ampmFormat>false</doma:ampmFormat></doma:outputInformation>
    <doma:valueInformation>
      <doma:valueTableRef adtcore:name="ZTAB" adtcore:type="TABL/DT" />
      <doma:appendExists>false</doma:appendExists>
      <doma:fixValues>${fixValues}</doma:fixValues>
    </doma:valueInformation>
  </doma:content>
</doma:domain>`;
}

function visibleDomainFixedValueRows(frame: string): number {
  return frame.split('\n').filter((line) => /^\s*\d+: V\d+/.test(line)).length;
}

test('DOMA page bounds fixed values and fits an adaptive PageRenderer frame', async () => {
  const response = parseResponse(schemaValidDomainWindowXml(50));
  const result = domainPage({
    url: '/sap/bc/adt/ddic/domains/zdom_window',
    response,
  });
  assert.ok(result, 'domain page should match the schema-shaped document');

  const instance = render(renderPageResult(result));
  rerenderWithRows(instance, 40, renderPageResult(result));
  await tick();

  // Frame/menu reserve is 10 rows; worst-case domain static rows plus window
  // chrome reserve 24 rows, leaving 6 fixed-value rows in a 40-row terminal.
  const frame = stripVTControlCharacters(instance.lastFrame() ?? '');
  assert.equal(visibleDomainFixedValueRows(frame), 6);
  assert.match(frame, /rows 1–6 of 50/);
  assert.match(frame, /↓ 44 more rows/);
  assert.match(frame, /Data Type: CHAR/);
  assert.ok(frameRowCount(frame) <= 40);
  instance.unmount();
});

test('TextPreview bounds long source and pages with n/p', async () => {
  const raw = Array.from(
    { length: 100 },
    (_, index) => `line-${String(index + 1).padStart(3, '0')}`,
  ).join('\n');

  const { lastFrame, stdin, unmount } = render(<TextPreview raw={raw} />);
  await tick();

  let frame = lastFrame() ?? '';
  assert.match(frame, /line-001/);
  assert.match(frame, /line-030/);
  assert.doesNotMatch(frame, /line-031/);
  assert.match(frame, /↓ 70 more lines/);
  assert.match(frame, /lines 1–30 of 100/);

  stdin.write('n');
  await tick();
  frame = lastFrame() ?? '';
  assert.match(frame, /line-031/);
  assert.match(frame, /lines 31–60 of 100/);

  stdin.write('p');
  await tick();
  frame = lastFrame() ?? '';
  assert.match(frame, /lines 1–30 of 100/);
  unmount();
});

test('TextPreview adapts inside PageRenderer and recomputes when rows change', async () => {
  const raw = Array.from(
    { length: 100 },
    (_, index) => `line-${String(index + 1).padStart(3, '0')}`,
  ).join('\n');
  const result: PageResult = {
    title: 'Preview',
    content: <TextPreview raw={raw} />,
    menu: [{ key: 'back', label: 'Back', isBack: true }],
    footer: 'test footer',
  };

  const instance = render(renderPageResult(result));
  rerenderWithRows(instance, 24, renderPageResult(result));
  await tick();

  // frame/menu reserve is 10 rows; preview margin plus worst-case window
  // chrome reserve 3 rows, leaving 11 rows in a 24-row terminal.
  let frame = instance.lastFrame() ?? '';
  assert.match(frame, /line-001/);
  assert.match(frame, /line-011/);
  assert.doesNotMatch(frame, /line-012/);
  assert.match(frame, /lines 1–11 of 100/);
  assert.ok(frameRowCount(frame) <= 24);

  rerenderWithRows(instance, 30, renderPageResult(result));
  await tick();
  frame = instance.lastFrame() ?? '';
  assert.match(frame, /line-017/);
  assert.doesNotMatch(frame, /line-018/);
  assert.match(frame, /lines 1–17 of 100/);
  assert.ok(frameRowCount(frame) <= 30);

  instance.stdin.write('n');
  await tick();
  frame = instance.lastFrame() ?? '';
  assert.match(frame, /↑ 17 more lines/);
  assert.match(frame, /lines 18–34 of 100/);
  assert.ok(frameRowCount(frame) <= 30);
  instance.unmount();
});

test('generic source pages include their own URL and endpoint rows in the TextPreview budget', async () => {
  const raw = Array.from(
    { length: 100 },
    (_, index) => `line-${String(index + 1).padStart(3, '0')}`,
  ).join('\n');
  const result = genericPage({
    url: '/sap/bc/adt/oo/classes/zcl_test/source/main',
    response: { raw, kind: 'text', data: {}, links: [] },
  });

  const instance = render(renderPageResult(result));
  rerenderWithRows(instance, 24, renderPageResult(result));
  await tick();

  // frame/menu reserve 10 + generic URL/endpoint rows 2 + preview
  // margin/window chrome 3 leaves 9 rows in a 24-row terminal.
  const frame = instance.lastFrame() ?? '';
  assert.match(frame, /line-001/);
  assert.match(frame, /line-009/);
  assert.doesNotMatch(frame, /line-010/);
  assert.match(frame, /lines 1–9 of 100/);
  assert.ok(frameRowCount(frame) <= 24);
  instance.unmount();
});

test('App resize listener follows the stdout stream supplied to Ink', async () => {
  const raw = Array.from(
    { length: 100 },
    (_, index) => `line-${String(index + 1).padStart(3, '0')}`,
  ).join('\n');
  const instance = render(
    <App
      fetch={async () => raw}
      startUrl="/sap/bc/adt/oo/classes/zcl_test/source/main"
    />,
  );
  await tick();

  let frame = instance.lastFrame() ?? '';
  assert.match(frame, /line-030/);
  assert.match(frame, /lines 1–30 of 100/);

  setStdoutRows(instance, 24);
  instance.stdout.emit('resize');
  await tick();

  frame = instance.lastFrame() ?? '';
  assert.match(frame, /line-009/);
  assert.doesNotMatch(frame, /line-010/);
  assert.match(frame, /lines 1–9 of 100/);
  assert.ok(frameRowCount(frame) <= 24);
  instance.unmount();
});

test('TextPreview omits paging controls when source fits in one window', async () => {
  const raw = Array.from(
    { length: 5 },
    (_, index) => `line-${String(index + 1).padStart(3, '0')}`,
  ).join('\n');

  const { lastFrame, unmount } = render(<TextPreview raw={raw} />);
  await tick();

  const frame = lastFrame() ?? '';
  assert.match(frame, /line-005/);
  assert.doesNotMatch(frame, /next page/);
  assert.doesNotMatch(frame, /lines 1–5 of 5/);
  unmount();
});
