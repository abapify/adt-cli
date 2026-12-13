import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseXsd } from '@abapify/ts-xsd';

const customXsdDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../.xsd/custom',
);

describe('custom XSD input validity', () => {
  it('every hand-maintained custom XSD is well-formed and parseable', () => {
    const files = readdirSync(customXsdDir)
      .filter((file) => file.endsWith('.xsd'))
      .sort();

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = readFileSync(join(customXsdDir, file), 'utf-8');
      expect(() => parseXsd(content), file).not.toThrow();
    }
  });
});
