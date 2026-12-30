import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CLI_WRITE_SAFETY_ENV,
  CliWriteSafetyConfigError,
  hasCliWriteSafetyEnv,
  loadCliWriteSafetyPolicy,
  resolveCliWriteSafetyPolicy,
} from './write-safety-config';

const NO_ENV = {} as const;

describe('CLI write-safety configuration', () => {
  it('is disabled without file or environment configuration', () => {
    expect(resolveCliWriteSafetyPolicy(undefined, NO_ENV)).toBeUndefined();
    expect(hasCliWriteSafetyEnv(NO_ENV)).toBe(false);
    expect(
      hasCliWriteSafetyEnv({ [CLI_WRITE_SAFETY_ENV.allowWrites]: '' }),
    ).toBe(true);
  });

  it('activates the shared safe default when any CLI write-safety env is present', () => {
    const policy = resolveCliWriteSafetyPolicy(undefined, {
      [CLI_WRITE_SAFETY_ENV.allowObjectTypes]: 'CLAS',
    });

    expect(policy?.readOnly).toBe(true);
    expect(policy?.allowWrites).toBe(false);
    expect(policy?.allowObjectTypes).toEqual(['CLAS']);
  });

  it('treats the general write opt-in as clearing only the implicit read-only default', () => {
    const policy = resolveCliWriteSafetyPolicy(undefined, {
      [CLI_WRITE_SAFETY_ENV.allowWrites]: '1',
    });

    expect(policy?.readOnly).toBe(false);
    expect(policy?.allowWrites).toBe(true);
    expect(policy?.allowActivation).toBe(false);
    expect(policy?.allowTransportMutation).toBe(false);
  });

  it('rejects contradictory explicit write and read-only intent', () => {
    expect(() =>
      resolveCliWriteSafetyPolicy(undefined, {
        [CLI_WRITE_SAFETY_ENV.allowWrites]: 'true',
        [CLI_WRITE_SAFETY_ENV.readOnly]: 'true',
      }),
    ).toThrow(CliWriteSafetyConfigError);
  });

  it('merges file policy first and lets environment values override individual fields', () => {
    const policy = resolveCliWriteSafetyPolicy(
      {
        allowWrites: true,
        allowObjectTypes: ['CLAS'],
        allowTransports: ['DEVK900001'],
      },
      {
        [CLI_WRITE_SAFETY_ENV.allowObjectTypes]: 'INTF,PROG',
      },
    );

    expect(policy?.readOnly).toBe(false);
    expect(policy?.allowWrites).toBe(true);
    expect(policy?.allowObjectTypes).toEqual(['INTF', 'PROG']);
    expect(policy?.allowTransports).toEqual(['DEVK900001']);
  });

  it('merges denyActions from file and lets the environment override the whole list', () => {
    const fileOnly = resolveCliWriteSafetyPolicy(
      { denyActions: ['source put'] },
      NO_ENV,
    );
    expect(fileOnly?.denyActions).toEqual(['source put']);

    const overridden = resolveCliWriteSafetyPolicy(
      { denyActions: ['source put'] },
      { [CLI_WRITE_SAFETY_ENV.denyActions]: 'import transport,gcts config' },
    );
    expect(overridden?.denyActions).toEqual([
      'import transport',
      'gcts config',
    ]);
  });

  it('validates denyActions grammar through the shared policy contract', () => {
    expect(() =>
      resolveCliWriteSafetyPolicy({ denyActions: ['source*'] }, NO_ENV),
    ).toThrow(CliWriteSafetyConfigError);
    expect(() =>
      resolveCliWriteSafetyPolicy(undefined, {
        [CLI_WRITE_SAFETY_ENV.denyActions]: 'source put,,import transport',
      }),
    ).toThrow('without empty entries');
  });

  it.each([
    [
      'boolean',
      { [CLI_WRITE_SAFETY_ENV.allowWrites]: 'maybe' },
      'must be a boolean',
    ],
    [
      'empty boolean',
      { [CLI_WRITE_SAFETY_ENV.allowWrites]: '' },
      'must not be empty',
    ],
    [
      'empty list',
      { [CLI_WRITE_SAFETY_ENV.allowTransports]: '   ' },
      'must not be empty',
    ],
    [
      'list',
      { [CLI_WRITE_SAFETY_ENV.allowObjectTypes]: 'CLAS,,PROG' },
      'without empty entries',
    ],
    [
      'unknown mode',
      { [CLI_WRITE_SAFETY_ENV.unknownOperations]: 'allow' },
      'deny-unless-read-shaped',
    ],
  ])('rejects invalid %s configuration', (_name, env, message) => {
    expect(() => resolveCliWriteSafetyPolicy(undefined, env)).toThrow(message);
  });

  it('rejects malformed file policy containers and schema versions', () => {
    expect(() => resolveCliWriteSafetyPolicy(true, NO_ENV)).toThrow(
      'must be a non-null object',
    );
    expect(() =>
      resolveCliWriteSafetyPolicy({ schemaVersion: 'other' }, NO_ENV),
    ).toThrow('Unsupported write-safety policy schema version');
    expect(() =>
      resolveCliWriteSafetyPolicy(
        { schemaVersion: null, readOnly: null, allowWrites: true },
        NO_ENV,
      ),
    ).toThrow('Invalid CLI write-safety policy');
  });

  it('fails closed when an explicit config file is missing', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'adt-cli-write-safety-config-'));
    try {
      await expect(
        loadCliWriteSafetyPolicy({
          cwd,
          configPath: 'missing.config.ts',
          env: NO_ENV,
        }),
      ).rejects.toThrow(
        'Failed to load CLI config for write-safety evaluation',
      );
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('rejects explicit config paths with traversal segments', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'adt-cli-write-safety-config-'));
    try {
      await expect(
        loadCliWriteSafetyPolicy({
          cwd,
          configPath: '../adt.config.ts',
          env: NO_ENV,
        }),
      ).rejects.toThrow('must not contain path traversal segments');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('fails closed when a discovered config file cannot be imported', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'adt-cli-write-safety-config-'));
    try {
      writeFileSync(
        join(cwd, 'adt.config.ts'),
        "throw new Error('config import failed');\n",
      );

      await expect(
        loadCliWriteSafetyPolicy({ cwd, env: NO_ENV }),
      ).rejects.toThrow(
        'Failed to load CLI config for write-safety evaluation',
      );
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('imports the config file from a path with spaces and URL-special characters', async () => {
    // A raw absolute path breaks dynamic import() on Windows (ERR_UNSUPPORTED_ESM_URL_SCHEME);
    // the loader must convert it to a file:// URL, which also has to escape these characters.
    const root = mkdtempSync(join(tmpdir(), 'adt-cli-write-safety-config-'));
    const cwd = join(root, 'my project #1 %20');
    try {
      mkdirSync(cwd);
      writeFileSync(
        join(cwd, 'adt.config.ts'),
        'export default { commands: [], writeSafety: { allowWrites: true } };\n',
      );

      const policy = await loadCliWriteSafetyPolicy({ cwd, env: NO_ENV });
      expect(policy?.allowWrites).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('loads writeSafety through the CLI config file and applies env overrides', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'adt-cli-write-safety-config-'));
    try {
      writeFileSync(
        join(cwd, 'adt.config.ts'),
        [
          'export default {',
          '  commands: [],',
          '  writeSafety: {',
          '    allowWrites: true,',
          "    allowObjectTypes: ['CLAS'],",
          "    denyActions: ['source put'],",
          '  },',
          '};',
        ].join('\n'),
      );

      const fileOnly = await loadCliWriteSafetyPolicy({ cwd, env: NO_ENV });
      expect(fileOnly?.allowWrites).toBe(true);
      expect(fileOnly?.readOnly).toBe(false);
      expect(fileOnly?.allowObjectTypes).toEqual(['CLAS']);
      expect(fileOnly?.denyActions).toEqual(['source put']);

      const overridden = await loadCliWriteSafetyPolicy({
        cwd,
        env: {
          [CLI_WRITE_SAFETY_ENV.allowObjectTypes]: 'PROG',
          [CLI_WRITE_SAFETY_ENV.denyActions]: 'import transport',
        },
      });
      expect(overridden?.allowObjectTypes).toEqual(['PROG']);
      expect(overridden?.denyActions).toEqual(['import transport']);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});
