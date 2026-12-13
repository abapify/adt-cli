import { InlineCodeScanner, tableSafeCodeSpan } from './inline-code';

function escapeAngles(text: string): string {
  return text.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

type EscapeMode = 'prose' | 'table-cell';

interface EscapeSegmentsInput {
  text: string;
  mode: EscapeMode;
}

/**
 * Escape plain Markdown/MDX text without changing inline-code literals.
 * Braces and backslashes are literal inside code spans, so applying the
 * prose escaping there would make copied examples incorrect.
 */
function escapeSegments(input: EscapeSegmentsInput): string {
  const plainPattern = input.mode === 'table-cell' ? /[\\{}|]/g : /[\\{}]/g;
  const escaped = InlineCodeScanner.scan(input.text)
    .map((segment) => {
      if (!segment.code) {
        return escapeAngles(
          segment.text.replace(plainPattern, String.raw`\$&`),
        );
      }
      return input.mode === 'table-cell'
        ? tableSafeCodeSpan(segment.text)
        : segment.text;
    })
    .join('');
  if (input.mode === 'prose') return escaped;
  return escaped.replace(/(?<![^\S\n])[^\S\n]*(?:\n[^\S\n]*)+/g, ' ');
}

/** Escape text for use in MDX prose (keeps line breaks). */
export function escapeText(text: string): string {
  return escapeSegments({ text, mode: 'prose' });
}

/** Escape text for use in a single Markdown table cell. */
export function escapeCell(text: string): string {
  return escapeSegments({ text, mode: 'table-cell' });
}
