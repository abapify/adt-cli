/**
 * Bounded content window — shared windowing model for long read-only page content.
 *
 * Row-based (one React node = one row), adaptive terminal-height window with
 * deterministic fallbacks when stdout.rows is unavailable (notably non-TTY and
 * ink-testing-library stdout). The budget is a bounded approximation, not exact
 * wrapped terminal-line geometry.
 *
 * Interaction contract: arrow keys belong to menu navigation. Content paging uses
 * `n`/`p` and Ink-supported pageUp/pageDown keys, so there is no conflict.
 *
 * Assumption: at most one paged window per page — Ink broadcasts input to every
 * useInput hook.
 */

import * as React from 'react';
import { useContext, useState } from 'react';
import { Box, Text, useInput, useStdout } from 'ink';
import {
  CONTENT_WINDOW_CONTROLS_RESERVE_ROWS,
  PageViewportBudgetContext,
  resolveAdaptiveContentPageSize,
} from './viewport-budget';

export const DEFAULT_CONTENT_PAGE_SIZE = 20;

export interface AdaptiveContentPageSizeOptions {
  /** Static rows inside the page surface surrounding the windowed rows. */
  surfaceReserveRows?: number;
  /** Deterministic size used when stdout.rows is unavailable or invalid. */
  fallbackPageSize?: number;
}

function requireSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`content window ${name} must be a safe integer`);
  }
}

/**
 * Resolve the adaptive page size for the current render. PageRenderer provides
 * its frame/menu reserve through context; standalone use has no invented frame
 * reserve. Terminal resizes recompute through the application's render path.
 */
export function useAdaptiveContentPageSize({
  surfaceReserveRows = 0,
  fallbackPageSize = DEFAULT_CONTENT_PAGE_SIZE,
}: AdaptiveContentPageSizeOptions = {}): number {
  requireSafeInteger(surfaceReserveRows, 'surfaceReserveRows');
  if (surfaceReserveRows < 0) {
    throw new Error('content window surfaceReserveRows must be non-negative');
  }
  const { stdout } = useStdout();
  const viewport = useContext(PageViewportBudgetContext);
  return resolveAdaptiveContentPageSize(
    viewport.terminalRows ?? stdout.rows,
    viewport.reserveRows + surfaceReserveRows,
    fallbackPageSize,
  );
}

export interface WindowOffsetInput {
  offset: number;
  total: number;
  pageSize: number;
}

export interface PageWindowOffsetInput extends WindowOffsetInput {
  direction: 1 | -1;
}

export interface ContentWindowInput {
  total: number;
  offset: number;
  pageSize?: number;
}

function validateWindowInputs({
  total,
  pageSize,
  offset,
}: WindowOffsetInput): void {
  requireSafeInteger(total, 'total');
  requireSafeInteger(pageSize, 'pageSize');
  requireSafeInteger(offset, 'offset');
  if (total < 0) {
    throw new Error('content window total must be non-negative');
  }
  if (pageSize < 1) {
    throw new Error('content window pageSize must be positive');
  }
}

/**
 * Normalize a paging offset onto an aligned page start within range.
 */
export function clampWindowOffset(input: WindowOffsetInput): number {
  const { offset, total, pageSize } = input;
  validateWindowInputs(input);
  if (total <= pageSize) return 0;
  const alignedOffset = Math.floor(offset / pageSize) * pageSize;
  const lastPageStart = Math.floor((total - 1) / pageSize) * pageSize;
  return Math.max(0, Math.min(alignedOffset, lastPageStart));
}

/**
 * Advance (direction = 1) or retreat (direction = -1) one aligned page.
 */
export function pageWindowOffset(input: PageWindowOffsetInput): number {
  const { offset, total, pageSize, direction } = input;
  const visibleOffset = clampWindowOffset({ offset, total, pageSize });
  return clampWindowOffset({
    offset: visibleOffset + direction * pageSize,
    total,
    pageSize,
  });
}

/**
 * Compute the visible slice [start, end) for a windowed list.
 */
export function contentWindow({
  total,
  offset,
  pageSize = DEFAULT_CONTENT_PAGE_SIZE,
}: ContentWindowInput): [number, number] {
  const start = clampWindowOffset({ offset, total, pageSize });
  return [start, Math.min(total, start + pageSize)];
}

export interface ContentWindow {
  start: number;
  end: number;
  total: number;
  pageSize: number;
}

export interface UseContentWindowInput {
  totalRows: number;
  pageSize?: number;
}

/**
 * Hook owning content-window offset state and keyboard paging.
 * Re-clamps on every render so shrinking content cannot strand the window.
 */
export function useContentWindow({
  totalRows,
  pageSize = DEFAULT_CONTENT_PAGE_SIZE,
}: UseContentWindowInput): ContentWindow {
  const [offset, setOffset] = useState(0);
  const [start, end] = contentWindow({ total: totalRows, offset, pageSize });

  useInput((input, key) => {
    const forward = input === 'n' || key.pageDown;
    const backward = input === 'p' || key.pageUp;
    if (!forward && !backward) return;
    setOffset((current) => {
      const visibleStart = clampWindowOffset({
        offset: current,
        total: totalRows,
        pageSize,
      });
      return pageWindowOffset({
        offset: visibleStart,
        total: totalRows,
        pageSize,
        direction: forward ? 1 : -1,
      });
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
  pageSize,
  surfaceReserveRows = 0,
}: Readonly<{
  rows: React.ReactNode[];
  /** Explicit fixed size override; omit for adaptive terminal-height sizing. */
  pageSize?: number;
  /** Static rows in the enclosing page surface outside this window. */
  surfaceReserveRows?: number;
}>): React.ReactNode {
  const adaptivePageSize = useAdaptiveContentPageSize({
    surfaceReserveRows:
      surfaceReserveRows + CONTENT_WINDOW_CONTROLS_RESERVE_ROWS,
  });
  const effectivePageSize = pageSize ?? adaptivePageSize;
  const { start, end, total } = useContentWindow({
    totalRows: rows.length,
    pageSize: effectivePageSize,
  });
  const paged = total > effectivePageSize;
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
