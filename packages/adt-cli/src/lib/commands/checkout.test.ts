import { describe, expect, it, vi } from 'vitest';
import { Command } from 'commander';
import type { ImportResult } from '../services/import/service';
import { createCheckoutCommand } from './checkout';

function successfulImportResult(): ImportResult {
  return {
    description: 'imported',
    totalObjects: 1,
    results: { success: 1, skipped: 0, failed: 0, deleted: 0 },
    objectsByType: { CLAS: 1 },
    outputPath: './src',
    objectName: 'ZCL_TEST',
    objectType: 'CLAS',
  };
}

describe('checkout object type commands', () => {
  it('passes the advertised exact object type selector to importObject', async () => {
    const importObject = vi.fn().mockResolvedValue(successfulImportResult());
    const program = new Command('adt');
    program.addCommand(
      createCheckoutCommand({
        initializeClient: () => Promise.resolve(undefined),
        createImportService: () => ({ importObject }),
      }),
    );
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    try {
      await program.parseAsync([
        'node',
        'adt',
        'checkout',
        'class',
        'ZCL_TEST',
      ]);
    } finally {
      log.mockRestore();
    }

    expect(importObject).toHaveBeenCalledWith(
      expect.objectContaining({
        objectName: 'ZCL_TEST',
        objectType: 'CLAS',
      }),
    );
  });
});
