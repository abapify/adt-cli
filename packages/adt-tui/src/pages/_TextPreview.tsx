/**
 * Paginated read-only plain-text/source preview.
 * Windowing is shared with typed pages via `useContentWindow`.
 */

import * as React from 'react';
import { Box, Text } from 'ink';
import { useContentWindow } from '../lib/content-window';

const TEXT_PREVIEW_PAGE_SIZE = 30;

export function TextPreview({
  raw,
}: Readonly<{ raw: string }>): React.ReactNode {
  const lines = raw.split('\n');
  const { start, end } = useContentWindow(lines.length, TEXT_PREVIEW_PAGE_SIZE);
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
      {lines.length > TEXT_PREVIEW_PAGE_SIZE && (
        <Text dimColor>
          {end < lines.length ? `↓ ${lines.length - end} more lines · ` : ''}
          lines {start + 1}–{end} of {lines.length} · [n] next page [p] previous
          page
        </Text>
      )}
    </Box>
  );
}
