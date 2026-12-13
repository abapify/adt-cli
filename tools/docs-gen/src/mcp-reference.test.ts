import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { generateMcpPages } from './mcp-reference';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url)).replace(
  /[/\\]$/,
  '',
);

describe('MCP reference generation', () => {
  it('documents the destination regex as a copyable inline-code literal', () => {
    const page = generateMcpPages(ROOT).find(
      (candidate) => candidate.id === 'mcp/tools/sap_transport',
    );
    assert.ok(page, 'missing generated sap_transport page');
    const content = page.render(undefined);
    const documented = content.match(/destination key matching `([^`]+)`/u);
    assert.ok(documented, 'missing documented destination regex');
    assert.equal(documented[1], '^[a-z][a-z0-9-]{1,62}$');
    assert.equal(content.includes('\\{1,62\\}'), false);
    assert.ok(/^[a-z][a-z0-9-]{1,62}$/.test('ab'));
  });

  it('omits unbounded length and item constraints', () => {
    const content = generateMcpPages(ROOT)
      .map((page) => page.render(undefined))
      .join('\n');
    assert.equal(content.includes('Length: 0–∞'), false);
    assert.equal(content.includes('Items: 0–∞'), false);
  });
});
