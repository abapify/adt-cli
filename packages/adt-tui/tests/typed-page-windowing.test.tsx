import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import * as React from 'react';
import type { ReactElement } from 'react';
import { render } from 'ink-testing-library';
import { parseResponse } from '../src/lib/parser';
import { messageClassPage } from '../src/pages/sap/bc/adt/messageclass/[slug]';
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
