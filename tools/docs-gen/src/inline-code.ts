export interface InlineSegment {
  text: string;
  code: boolean;
}

function codeSpan(text: string): string {
  const fence = '`'.repeat(
    Math.max(1, ...(text.match(/`+/g) ?? []).map((run) => run.length + 1)),
  );
  return `${fence}${text}${fence}`;
}

/**
 * Inline code that is safe inside a table cell. A `|` cannot be escaped
 * inside a code span without also mangling backslashes, so each side of
 * a `|` gets its own span: `"a" | "b"` becomes `"a"` \| `"b"`.
 */
export function code(text: string): string {
  return text
    .split('|')
    .map((part) => part.trim())
    .map(codeSpan)
    .join(String.raw` \| `);
}

/** Split pipes inside a table-cell code span using the same seam as `code()`. */
export function tableSafeCodeSpan(span: string): string {
  let fenceLength = 0;
  while (span[fenceLength] === '`') fenceLength += 1;
  const inner = span.slice(fenceLength, -fenceLength);
  if (!inner.includes('|')) return span;
  return inner
    .split('|')
    .map(codeSpan)
    .join(String.raw` \| `);
}

/**
 * Scanner for the small inline-code subset docs-gen needs when escaping
 * generated fragments. It keeps unmatched/escaped opening backticks in plain
 * text and recognizes exact-length closing backtick fences.
 */
export class InlineCodeScanner {
  private index = 0;
  private plainStart = 0;
  private openingFenceLength = 0;

  private constructor(private readonly input: string) {}

  static scan(input: string): InlineSegment[] {
    return new InlineCodeScanner(input).scan();
  }

  private scan(): InlineSegment[] {
    const segments: InlineSegment[] = [];
    while (this.index < this.input.length) {
      if (this.input[this.index] !== '`') {
        this.index += 1;
        continue;
      }
      if (this.isEscapedBacktick()) {
        this.index += 1;
        continue;
      }

      const openingStart = this.index;
      this.openingFenceLength = this.readOpeningFence();
      const closeStart = this.findClosingFence();
      if (closeStart === -1) continue;

      if (openingStart > this.plainStart) {
        segments.push({
          text: this.input.slice(this.plainStart, openingStart),
          code: false,
        });
      }
      const end = closeStart + this.openingFenceLength;
      segments.push({
        text: this.input.slice(openingStart, end),
        code: true,
      });
      this.index = end;
      this.plainStart = end;
    }

    if (this.plainStart < this.input.length) {
      segments.push({
        text: this.input.slice(this.plainStart),
        code: false,
      });
    }
    return segments;
  }

  private isEscapedBacktick(): boolean {
    let backslashes = 0;
    let position = this.index - 1;
    while (this.input[position] === '\\') {
      backslashes += 1;
      position -= 1;
    }
    return backslashes % 2 === 1;
  }

  private readOpeningFence(): number {
    const start = this.index;
    while (this.input[this.index] === '`') this.index += 1;
    return this.index - start;
  }

  private findClosingFence(): number {
    let search = this.index;
    while (search < this.input.length) {
      if (this.input[search] !== '`') {
        search += 1;
        continue;
      }
      const runStart = search;
      while (this.input[search] === '`') search += 1;
      if (search - runStart === this.openingFenceLength) return runStart;
    }
    return -1;
  }
}
