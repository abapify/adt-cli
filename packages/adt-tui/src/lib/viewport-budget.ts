/**
 * Shared terminal-height budget for bounded content windows.
 *
 * The budget is row-based structural layout accounting, not exact viewport
 * geometry: individual React rows may wrap to multiple terminal lines.
 */

import { createContext } from 'react';

/**
 * Rows consumed by PageRenderer outside page content and the menu:
 * outer vertical padding (2), bordered header + margin (4), content bottom
 * margin (1), and footer margin + one footer row (2).
 */
export const PAGE_FRAME_RESERVE_ROWS = 9;

/** Maximum above/below hidden-row evidence lines owned by a content window. */
export const CONTENT_WINDOW_CONTROLS_RESERVE_ROWS = 2;

export const MENU_PAGE_SIZE = 15;

function requireSafeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`viewport budget ${name} must be a safe integer`);
  }
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

/**
 * Worst-case rendered rows for the existing bounded menu. A menu one row
 * longer than its window can show only one directional indicator at a time;
 * longer menus can show both when the selection is between the ends.
 */
export function menuRowBudget(
  menuLength: number,
  pageSize = MENU_PAGE_SIZE,
): number {
  requireSafeInteger(menuLength, 'menuLength');
  requireSafeInteger(pageSize, 'pageSize');
  if (menuLength < 0) {
    throw new Error('viewport budget menuLength must be non-negative');
  }
  if (pageSize < 1) {
    throw new Error('viewport budget pageSize must be positive');
  }
  if (menuLength <= pageSize) return menuLength;
  const indicatorRows = menuLength === pageSize + 1 ? 1 : 2;
  return pageSize + indicatorRows;
}

/**
 * Resolve a positive row budget from terminal height. Missing or invalid
 * terminal rows are normal in non-TTY/test environments and use the fallback.
 */
export function resolveAdaptiveContentPageSize(
  terminalRows: unknown,
  reserveRows: number,
  fallbackPageSize: number,
): number {
  requireSafeInteger(reserveRows, 'reserveRows');
  requireSafeInteger(fallbackPageSize, 'fallbackPageSize');
  if (reserveRows < 0) {
    throw new Error('viewport budget reserveRows must be non-negative');
  }
  if (fallbackPageSize < 1) {
    throw new Error('viewport budget fallbackPageSize must be positive');
  }
  if (!isPositiveSafeInteger(terminalRows)) {
    return fallbackPageSize;
  }
  return Math.max(1, terminalRows - reserveRows);
}

export interface PageViewportBudget {
  /** Rows reserved by framework chrome around the page content. */
  reserveRows: number;
  /**
   * Terminal rows observed by PageRenderer. Keeping this in context is
   * deliberate: a resize-triggered render must invalidate memoized/page-owned
   * content element identity so adaptive hooks read the new height.
   */
  terminalRows?: unknown;
}

/**
 * PageRenderer supplies the real frame/menu budget. The zero default keeps
 * standalone component tests and custom embedding free of invented chrome.
 */
export const PageViewportBudgetContext = createContext<PageViewportBudget>({
  reserveRows: 0,
});
