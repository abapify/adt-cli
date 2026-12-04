import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readServiceKey, resolveServiceKeyFromEnv } from '../src/utils/env';

function serviceKey(systemId: string): string {
  return JSON.stringify({
    uaa: {
      clientid: 'sb-example',
      clientsecret: 'test-secret',
      url: 'https://authentication.example.com',
    },
    url: 'https://sap.example.com',
    systemid: systemId,
  });
}

const ENV_KEYS = ['ADT_SERVICE_KEY', 'COPILOT_ADT_SERVICE_KEY'] as const;
const originalEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
);

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('resolveServiceKeyFromEnv', () => {
  it('returns null when neither service-key environment variable is set', () => {
    delete process.env.ADT_SERVICE_KEY;
    delete process.env.COPILOT_ADT_SERVICE_KEY;

    expect(resolveServiceKeyFromEnv()).toBeNull();
  });

  it('resolves a raw JSON service key from ADT_SERVICE_KEY', () => {
    process.env.ADT_SERVICE_KEY = serviceKey('DEV');
    delete process.env.COPILOT_ADT_SERVICE_KEY;

    const destination = resolveServiceKeyFromEnv();

    expect(destination?.type).toBe('@abapify/adt-auth/plugins/service-key');
    expect(destination?.options).toMatchObject({
      url: 'https://sap.example.com',
      serviceKey: expect.objectContaining({ systemid: 'DEV' }),
    });
  });

  it('falls back to COPILOT_ADT_SERVICE_KEY', () => {
    delete process.env.ADT_SERVICE_KEY;
    process.env.COPILOT_ADT_SERVICE_KEY = serviceKey('COP');

    const destination = resolveServiceKeyFromEnv();

    expect(destination?.type).toBe('@abapify/adt-auth/plugins/service-key');
    expect(destination?.options).toMatchObject({
      serviceKey: expect.objectContaining({ systemid: 'COP' }),
    });
  });

  it('uses canonical ADT_SERVICE_KEY when both aliases are set', () => {
    process.env.ADT_SERVICE_KEY = serviceKey('DEV');
    process.env.COPILOT_ADT_SERVICE_KEY = serviceKey('COP');

    const destination = resolveServiceKeyFromEnv();

    expect(destination?.options).toMatchObject({
      serviceKey: expect.objectContaining({ systemid: 'DEV' }),
    });
  });

  it('does not let an empty canonical variable mask the Copilot fallback', () => {
    process.env.ADT_SERVICE_KEY = '  ';
    process.env.COPILOT_ADT_SERVICE_KEY = serviceKey('COP');

    const destination = resolveServiceKeyFromEnv();

    expect(destination?.type).toBe('@abapify/adt-auth/plugins/service-key');
    expect(destination?.options).toMatchObject({
      serviceKey: expect.objectContaining({ systemid: 'COP' }),
    });
  });

  it('returns null when COPILOT_ADT_SERVICE_KEY is blank', () => {
    delete process.env.ADT_SERVICE_KEY;
    process.env.COPILOT_ADT_SERVICE_KEY = '  ';

    expect(resolveServiceKeyFromEnv()).toBeNull();
  });

  it('returns null when both service-key aliases are blank', () => {
    process.env.ADT_SERVICE_KEY = '  ';
    process.env.COPILOT_ADT_SERVICE_KEY = '  ';

    expect(resolveServiceKeyFromEnv()).toBeNull();
  });
});

describe('readServiceKey', () => {
  it('rejects sibling paths that only share the cwd prefix', () => {
    expect(() => readServiceKey('../adt-auth-evil/service-key.json')).toThrow(
      /path traversal/,
    );
  });

  it('rejects in-tree symlinks that resolve outside the working directory', () => {
    const outsideDir = mkdtempSync(path.join(os.tmpdir(), 'adt-auth-outside-'));
    const insideDir = mkdtempSync(path.join(process.cwd(), '.tmp-env-inside-'));
    try {
      const target = path.join(outsideDir, 'service-key.json');
      const link = path.join(insideDir, 'service-key.json');
      writeFileSync(target, serviceKey('DEV'));
      symlinkSync(target, link);

      expect(() => readServiceKey(path.relative(process.cwd(), link))).toThrow(
        /path traversal/,
      );
    } finally {
      rmSync(outsideDir, { recursive: true, force: true });
      rmSync(insideDir, { recursive: true, force: true });
    }
  });
});
