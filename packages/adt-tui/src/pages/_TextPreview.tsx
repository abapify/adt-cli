/**
 * Paginated read-only plain-text/source preview.
 * Windowing is shared with typed pages via `useContentWindow`.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import {
  useAdaptiveContentPageSize,
  useContentWindow,
} from '../lib/content-window';
import { CONTENT_WINDOW_CONTROLS_RESERVE_ROWS } from '../lib/viewport-budget';

const TEXT_PREVIEW_FALLBACK_PAGE_SIZE = 30;
const TEXT_PREVIEW_MARGIN_ROWS = 1;

export function TextPreview({
  raw,
  surfaceReserveRows = 0,
}: Readonly<{
  raw: string;
  /** Static rows rendered by the enclosing page outside this preview. */
  surfaceReserveRows?: number;
}>): React.ReactNode {
  const lines = raw.split('\n');
  const pageSize = useAdaptiveContentPageSize({
    surfaceReserveRows:
      surfaceReserveRows +
      TEXT_PREVIEW_MARGIN_ROWS +
      CONTENT_WINDOW_CONTROLS_RESERVE_ROWS,
    fallbackPageSize: TEXT_PREVIEW_FALLBACK_PAGE_SIZE,
  });
  const { start, end } = useContentWindow({
    totalRows: lines.length,
    pageSize,
  });
  const visible = lines.slice(start, end);

  return (
    <Box
      flexDirection="column"
      marginTop={1}
    >
      {start > 0 && <Text dimColor> ↑ {start} more lines</Text>}
      {visible.map((line, index) => {
        const lineNumber = start + index + 1;
        return (
          <Text
            key={lineNumber}
            wrap="wrap"
          >
            <Text dimColor>{String(lineNumber).padStart(4)} </Text>
            {line}
          </Text>
        );
      })}
      {lines.length > pageSize && (
        <Text dimColor>
          {end < lines.length ? `↓ ${lines.length - end} more lines · ` : ''}
          lines {start + 1}–{end} of {lines.length} · [n] next page [p] previous
          page
        </Text>
      )}
    </Box>
  );
}
