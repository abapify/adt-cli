import { describe, expect, it, vi } from 'vitest';
import { createAdkContract } from '../src/base/adt';
import type { AdtClient } from '../src/base/adt';

describe('createAdkContract', () => {
  it('passes the messageclass contract through', () => {
    const messageclass = { get: vi.fn() };
    const client = {
      adt: {
        oo: {},
        packages: {},
        cts: {},
        core: {},
        repository: {},
        programs: {},
        functions: {},
        ddic: {},
        messageclass,
        bo: {},
      },
    } as unknown as AdtClient;

    expect(createAdkContract(client).messageclass).toBe(messageclass);
  });
});
