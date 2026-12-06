/**
 * Paginated read-only plain-text/source preview.
 */

import { useState } from 'react';
import { Box, Text, useInput } from 'ink';

export function TextPreview({ raw }: Readonly<{ raw: string }>) {
  const pageSize = 30;
  const lines = raw.split('\n');
  const maxOffset = Math.max(
    0,
    Math.ceil((lines.length - pageSize) / pageSize) * pageSize,
  );
  const [offset, setOffset] = useState(0);
  const boundedOffset = Math.min(offset, maxOffset);
  const visible = lines.slice(boundedOffset, boundedOffset + pageSize);

  useInput((input) => {
    if (input === 'n') {
      setOffset((current) => Math.min(maxOffset, current + pageSize));
    } else if (input === 'p') {
      setOffset((current) => Math.max(0, current - pageSize));
    }
  });

  return (
    <Box
      flexDirection="column"
      marginTop={1}
    >
      {visible.map((line, index) => {
        const lineNumber = boundedOffset + index + 1;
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
      <Text dimColor>
        lines {boundedOffset + 1}–{boundedOffset + visible.length} of{' '}
        {lines.length} · [n] next page [p] previous page
      </Text>
    </Box>
  );
}
