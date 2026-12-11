import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import type { ReactNode } from 'react';
import { Text } from 'ink';
import { render } from 'ink-testing-library';
import {
  WindowedRows,
  clampWindowOffset,
  contentWindow,
  pageWindowOffset,
} from '../src/lib/content-window';

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

test('clampWindowOffset keeps offsets on valid aligned page starts', () => {
  assert.equal(clampWindowOffset(-5, 100, 20), 0);
  assert.equal(clampWindowOffset(0, 100, 20), 0);
  assert.equal(clampWindowOffset(95, 100, 20), 80);
  assert.equal(clampWindowOffset(1000, 100, 20), 80);
  // partial final content forms a short aligned page rather than overlapping
  assert.equal(clampWindowOffset(40, 45, 20), 40);
  assert.equal(clampWindowOffset(30, 45, 20), 20);
  // content smaller than the window never scrolls
  assert.equal(clampWindowOffset(10, 15, 20), 0);
});

test('pageWindowOffset steps one page in each direction within bounds', () => {
  assert.equal(pageWindowOffset(0, 100, 20, 1), 20);
  assert.equal(pageWindowOffset(20, 100, 20, -1), 0);
  assert.equal(pageWindowOffset(0, 100, 20, -1), 0);
  assert.equal(pageWindowOffset(60, 100, 20, 1), 80);
  assert.equal(pageWindowOffset(80, 100, 20, 1), 80);
});

test('pageWindowOffset retreats from a partial final page without overlap', () => {
  assert.equal(pageWindowOffset(20, 45, 20, 1), 40);
  assert.equal(pageWindowOffset(40, 45, 20, -1), 20);
  assert.equal(pageWindowOffset(20, 45, 20, -1), 0);
  assert.equal(pageWindowOffset(20, 25, 20, -1), 0);
});

test('pageWindowOffset validates before arithmetic and clamps large safe offsets', () => {
  assert.throws(
    () => pageWindowOffset(Number.EPSILON, 100, 20, 1),
    /offset must be a safe integer/,
  );
  assert.equal(pageWindowOffset(Number.MAX_SAFE_INTEGER, 100, 20, 1), 80);
});

test('contentWindow slices [start, end) clamped to total', () => {
  assert.deepEqual(contentWindow(100, 0, 20), [0, 20]);
  assert.deepEqual(contentWindow(100, 80, 20), [80, 100]);
  assert.deepEqual(contentWindow(95, 90, 20), [80, 95]);
  assert.deepEqual(contentWindow(10, 0, 20), [0, 10]);
});

test('window math rejects invalid public inputs before producing bad slices', () => {
  assert.throws(() => contentWindow(10, 0, 0), /pageSize must be positive/);
  assert.throws(() => contentWindow(-1, 0, 20), /total must be non-negative/);
  assert.throws(
    () => contentWindow(10, 0.5, 20),
    /offset must be a safe integer/,
  );
  assert.throws(
    () => contentWindow(10, 0, 1.5),
    /pageSize must be a safe integer/,
  );
  assert.throws(
    () => pageWindowOffset(0.5, 100, 20, -1),
    /offset must be a safe integer/,
  );
});

function buildRows(count: number): ReactNode[] {
  return Array.from({ length: count }, (_, index) => (
    <Text key={index}>row {index + 1}</Text>
  ));
}

test('WindowedRows bounds long content and shows hidden-row evidence', async () => {
  const { lastFrame, unmount } = render(<WindowedRows rows={buildRows(50)} />);
  await tick();

  const frame = lastFrame() ?? '';
  assert.match(frame, /row 1/);
  assert.match(frame, /row 20/);
  assert.doesNotMatch(frame, /row 21/);
  assert.match(frame, /↓ 30 more rows/);
  assert.match(frame, /rows 1–20 of 50/);
  assert.doesNotMatch(frame, /↑ \d+ more rows/);
  unmount();
});

test('WindowedRows renders everything without indicators when content fits', async () => {
  const { lastFrame, unmount } = render(<WindowedRows rows={buildRows(5)} />);
  await tick();

  const frame = lastFrame() ?? '';
  assert.match(frame, /row 5/);
  assert.doesNotMatch(frame, /more rows/);
  unmount();
});

test('WindowedRows pages forward with n and backward with p', async () => {
  const { lastFrame, stdin, unmount } = render(
    <WindowedRows rows={buildRows(50)} />,
  );
  await tick();

  stdin.write('n');
  await tick();
  let frame = lastFrame() ?? '';
  assert.match(frame, /↑ 20 more rows/);
  assert.match(frame, /row 21/);
  assert.match(frame, /row 40/);
  assert.doesNotMatch(frame, /row 41/);
  assert.match(frame, /↓ 10 more rows/);
  assert.match(frame, /rows 21–40 of 50/);

  stdin.write('p');
  await tick();
  frame = lastFrame() ?? '';
  assert.match(frame, /rows 1–20 of 50/);
  assert.doesNotMatch(frame, /↑ \d+ more rows/);
  unmount();
});

test('WindowedRows uses an aligned final page and back-pages without overlap', async () => {
  const { lastFrame, stdin, unmount } = render(
    <WindowedRows rows={buildRows(45)} />,
  );
  await tick();

  for (const input of ['n', 'n', 'n', 'n']) {
    stdin.write(input);
    await tick();
  }
  let frame = lastFrame() ?? '';
  // 45 rows, page size 20: the final aligned page starts at 40
  assert.match(frame, /rows 41–45 of 45/);
  assert.match(frame, /↑ 40 more rows/);
  assert.doesNotMatch(frame, /↓ \d+ more rows/);

  stdin.write('p');
  await tick();
  frame = lastFrame() ?? '';
  assert.match(frame, /rows 21–40 of 45/);
  assert.match(frame, /↑ 20 more rows/);
  assert.match(frame, /↓ 5 more rows/);
  unmount();
});

test('WindowedRows supports terminal PageDown and PageUp sequences', async () => {
  const { lastFrame, stdin, unmount } = render(
    <WindowedRows rows={buildRows(50)} />,
  );
  await tick();

  stdin.write('\u001B[6~');
  await tick();
  assert.match(lastFrame() ?? '', /rows 21–40 of 50/);

  stdin.write('\u001B[5~');
  await tick();
  assert.match(lastFrame() ?? '', /rows 1–20 of 50/);
  unmount();
});
test('WindowedRows ignores arrow keys — they belong to menu navigation', async () => {
  const { lastFrame, stdin, unmount } = render(
    <WindowedRows rows={buildRows(50)} />,
  );
  await tick();

  // down/up arrow escape sequences as delivered by terminals
  stdin.write('\u001B[B');
  stdin.write('\u001B[A');
  await tick();
  const frame = lastFrame() ?? '';
  assert.match(frame, /rows 1–20 of 50/);
  assert.doesNotMatch(frame, /↑ \d+ more rows/);
  unmount();
});

test('WindowedRows pages relative to the clamped visible window after rows shrink', async () => {
  const { lastFrame, rerender, stdin, unmount } = render(
    <WindowedRows rows={buildRows(50)} />,
  );
  await tick();

  stdin.write('n');
  await tick();
  assert.match(lastFrame() ?? '', /rows 21–40 of 50/);

  rerender(<WindowedRows rows={buildRows(25)} />);
  await tick();
  assert.match(lastFrame() ?? '', /rows 21–25 of 25/);

  stdin.write('p');
  await tick();
  const frame = lastFrame() ?? '';
  assert.match(frame, /rows 1–20 of 25/);
  unmount();
});
