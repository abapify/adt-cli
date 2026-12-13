import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeCell, escapeText } from './escape';
import { code } from './inline-code';

describe('Markdown/MDX escaping', () => {
  it('keeps regex quantifiers copyable inside inline code', () => {
    const text = 'an ADT destination key matching `^[a-z][a-z0-9-]{1,62}$`.';
    assert.equal(escapeCell(text), text);
  });

  it('escapes MDX braces only outside inline code', () => {
    assert.equal(
      escapeText('Use {expression} outside and `{expression}` inside.'),
      'Use \\{expression\\} outside and `{expression}` inside.',
    );
  });

  it('escapes backslashes only outside inline code', () => {
    assert.equal(escapeText('plain \\ and `\\`'), 'plain \\\\ and `\\`');
  });

  it('escapes angle brackets only outside inline code', () => {
    assert.equal(
      escapeText('Use <T> outside and `<T>` inside.'),
      'Use &lt;T&gt; outside and `<T>` inside.',
    );
  });

  it('escapes plain table pipes and keeps generated split pipe code safe', () => {
    assert.equal(escapeCell('a | b'), 'a \\| b');
    assert.equal(code('a | b'), '`a` \\| `b`');
  });

  it('splits pipes inside inline code before they can break a table cell', () => {
    assert.equal(
      escapeCell('Pattern: `^(foo|bar)$`.'),
      'Pattern: `^(foo` \\| `bar)$`.',
    );
  });

  it('preserves longer inline-code fences', () => {
    const text = 'use ``a ` `{copyable}`` literally';
    assert.equal(escapeText(text), text);
  });

  it('does not treat an escaped backtick as an inline-code fence', () => {
    assert.equal(
      escapeText('literal \\` brace {x}'),
      'literal ' + '\\'.repeat(2) + '` brace \\{x\\}',
    );
  });
});
