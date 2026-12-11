/**
 * Bounded content window — shared windowing model for long read-only page content.
 *
 * Row-based (one React node = one row), fixed-size deterministic window: Ink in
 * unit tests has no reliable terminal viewport, so the page size is a defensible
 * fixed default rather than adaptive terminal-height layout.
 *
 * Interaction contract: arrow keys belong to menu navigation. Content paging uses
 * `n`/`p` and Ink-supported pageUp/pageDown keys, so there is no conflict.
 *
 * Assumption: at most one paged window per page — Ink broadcasts input to every
 * useInput hook.
 */

import * as React from 'react';
import { useState } from 'react';
import { Box, Text, useInput } from 'ink';

export const DEFAULT_CONTENT_PAGE_SIZE = 20;

function requireSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`content window ${name} must be a safe integer`);
  }
}

function validateWindowInputs(
  total: number,
  pageSize: number,
  offset?: number,
): void {
  requireSafeInteger(total, 'total');
  requireSafeInteger(pageSize, 'pageSize');
  if (offset !== undefined) requireSafeInteger(offset, 'offset');
  if (total < 0) {
    throw new Error('content window total must be non-negative');
  }
  if (pageSize < 1) {
    throw new Error('content window pageSize must be positive');
  }
}

/**
 * Clamp a paging offset so the window never goes out of range.
 */
export function clampWindowOffset(
  offset: number,
  total: number,
  pageSize: number,
): number {
  validateWindowInputs(total, pageSize, offset);
  const maxOffset = Math.max(0, total - pageSize);
  return Math.max(0, Math.min(offset, maxOffset));
}

/**
 * Advance (direction = 1) or retreat (direction = -1) one page within bounds.
 */
export function pageWindowOffset(
  offset: number,
  total: number,
  pageSize: number,
  direction: 1 | -1,
): number {
  return clampWindowOffset(offset + direction * pageSize, total, pageSize);
}

/**
 * Compute the visible slice [start, end) for a windowed list.
 */
export function contentWindow(
  total: number,
  offset: number,
  pageSize = DEFAULT_CONTENT_PAGE_SIZE,
): [number, number] {
  const start = clampWindowOffset(offset, total, pageSize);
  return [start, Math.min(total, start + pageSize)];
}

export interface ContentWindow {
  start: number;
  end: number;
  total: number;
  pageSize: number;
}

/**
 * Hook owning content-window offset state and keyboard paging.
 * Re-clamps on every render so shrinking content cannot strand the window.
 */
export function useContentWindow(
  totalRows: number,
  pageSize = DEFAULT_CONTENT_PAGE_SIZE,
): ContentWindow {
  const [offset, setOffset] = useState(0);
  const [start, end] = contentWindow(totalRows, offset, pageSize);

  useInput((input, key) => {
    const forward = input === 'n' || key.pageDown;
    const backward = input === 'p' || key.pageUp;
    if (!forward && !backward) return;
    setOffset((current) => {
      const visibleStart = clampWindowOffset(current, totalRows, pageSize);
      return pageWindowOffset(
        visibleStart,
        totalRows,
        pageSize,
        forward ? 1 : -1,
      );
    });
  });

  return { start, end, total: totalRows, pageSize };
}

/**
 * Render a bounded slice of row nodes with hidden-row evidence.
 * Rows must be keyed React nodes.
 */
export function WindowedRows({
  rows,
  pageSize = DEFAULT_CONTENT_PAGE_SIZE,
}: Readonly<{
  rows: React.ReactNode[];
  pageSize?: number;
}>): React.ReactNode {
  const { start, end, total } = useContentWindow(rows.length, pageSize);
  const paged = total > pageSize;
  return (
    <Box flexDirection="column">
      {start > 0 && <Text dimColor> ↑ {start} more rows</Text>}
      {rows.slice(start, end)}
      {paged && (
        <Text dimColor>
          {' '}
          {end < total ? `↓ ${total - end} more rows · ` : ''}rows {start + 1}–
          {end} of {total} · [n] next page [p] previous page
        </Text>
      )}
    </Box>
  );
}
