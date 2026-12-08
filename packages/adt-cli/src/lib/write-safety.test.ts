import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Command } from 'commander';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  WRITE_SAFETY_AUDIT_LOG_ENV,
  WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
  WriteSafetyAuditError,
  currentWriteSafetyRuntimeContext,
  resolveWriteSafetyPolicy,
  type ResolvedWriteSafetyPolicy,
} from '@abapify/adt-services';
import {
  cliWriteSafetyInvocations,
  isCliWriteSafetyDenialError,
  registerCliWriteSafetyBoundary,
} from './write-safety';
import { CLI_WRITE_SAFETY_ENV } from './write-safety-config';
import { createCLI } from './cli';

const STRICT_POLICY = resolveWriteSafetyPolicy({});
const WRITE_POLICY = resolveWriteSafetyPolicy({
  readOnly: false,
  allowWrites: true,
});

function createProgram(policy: ResolvedWriteSafetyPolicy | undefined): Command {
  const program = new Command('adt');
  registerCliWriteSafetyBoundary(program, {
    loadPolicy: () => Promise.resolve(policy),
  });
  return program;
}

function addProbeCommands(program: Command, onRun: () => void): void {
  const probe = new Command('probe');
  probe.addCommand(new Command('get').action(onRun));
  probe.addCommand(new Command('write').action(onRun));
  program.addCommand(probe);
}

function addSourcePut(program: Command, onRun: () => void): void {
  const put = new Command('put')
    .argument('<objectName>')
    .argument('<file>')
    .option('--type <type>')
    .option('--transport <transport>')
    .option('--json')
    .action(onRun);
  program.addCommand(new Command('source').addCommand(put));
}

function addSourceGet(program: Command, onRun: () => void): void {
  const get = new Command('get')
    .argument('<objectName>')
    .option('--type <type>')
    .action(onRun);
  program.addCommand(new Command('source').addCommand(get));
}

function addAuthLogin(program: Command, onRun: () => void): void {
  program.addCommand(
    new Command('auth').addCommand(new Command('login').action(onRun)),
  );
}

function addClassWrite(program: Command, onRun: () => void): void {
  const write = new Command('write')
    .argument('<name>')
    .argument('[file]')
    .option('--transport <transport>')
    .option('--activate')
    .action(onRun);
  program.addCommand(new Command('class').addCommand(write));
}

function addClassCreate(program: Command, onRun: () => void): void {
  const create = new Command('create')
    .argument('<name>')
    .argument('<description>')
    .argument('<package>')
    .option('--transport <transport>')
    .action(onRun);
  program.addCommand(new Command('class').addCommand(create));
}

function addCheckin(program: Command, onRun: () => void): void {
  program.addCommand(
    new Command('checkin')
      .argument('<directory>')
      .option('--dry-run')
      .option('--no-activate')
      .action(onRun),
  );
}

function addGctsConfig(program: Command, onRun: () => void): void {
  const config = new Command('config')
    .argument('<rid>')
    .argument('[action]')
    .argument('[key]')
    .action(onRun);
  program.addCommand(new Command('gcts').addCommand(config));
}

function addCtsTreeConfig(program: Command, onRun: () => void): void {
  const config = new Command('config').option('--edit').action(onRun);
  program.addCommand(
    new Command('cts').addCommand(new Command('tree').addCommand(config)),
  );
}

function stderrText(spy: ReturnType<typeof vi.spyOn>): string {
  return spy.mock.calls.map((call: unknown[]) => String(call[0])).join('');
}

describe('CLI write-safety boundary', () => {
  let stderr: ReturnType<typeof vi.spyOn>;
  let stdout: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stderr.mockRestore();
    stdout.mockRestore();
    vi.unstubAllEnvs();
  });

  it('leaves unconfigured CLI mutation-shaped commands unenforced', async () => {
    const program = createProgram(undefined);
    const run = vi.fn();
    addProbeCommands(program, run);

    await program.parseAsync(['node', 'adt', 'probe', 'write']);

    expect(run).toHaveBeenCalledTimes(1);
    expect(stderr).not.toHaveBeenCalled();
  });

  it('allows an unknown positive read-shaped command under the strict default policy', async () => {
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addProbeCommands(program, run);

    await program.parseAsync(['node', 'adt', 'probe', 'get']);

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('denies unknown mutation-shaped commands under the strict default policy', async () => {
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addProbeCommands(program, run);

    await expect(
      program.parseAsync(['node', 'adt', 'probe', 'write']),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    expect(run).not.toHaveBeenCalled();
    expect(stderrText(stderr)).toContain(
      'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED',
    );
  });

  it('denies an inventoried source write in read-only mode before the handler runs', async () => {
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addSourcePut(program, run);

    await expect(
      program.parseAsync([
        'node',
        'adt',
        'source',
        'put',
        'ZSECRET_OBJECT',
        'input.abap',
        '--type',
        'CLAS',
        '--transport',
        'DEVK900001',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    expect(run).not.toHaveBeenCalled();
    const text = stderrText(stderr);
    expect(text).toContain('WRITE_SAFETY_READ_ONLY_MODE');
    expect(text).toContain('ADT_WRITE_SAFETY_ALLOW_WRITES');
    expect(text).not.toContain('ZSECRET_OBJECT');
    expect(text).not.toContain('DEVK900001');
  });

  it('permits the same source-write shape after the explicit write opt-in', async () => {
    const program = createProgram(WRITE_POLICY);
    const run = vi.fn();
    addSourcePut(program, run);

    await program.parseAsync([
      'node',
      'adt',
      'source',
      'put',
      'ZOBJECT',
      'input.abap',
      '--type',
      'CLAS',
    ]);

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('activates exact runtime context inside the scoped command action', async () => {
    const program = createProgram(WRITE_POLICY);
    const seen: unknown[] = [];
    addSourcePut(program, () => {
      seen.push(currentWriteSafetyRuntimeContext());
    });

    await program.parseAsync([
      'node',
      'adt',
      'source',
      'put',
      'ZOBJECT',
      'input.abap',
      '--type',
      'CLAS',
      '--transport',
      'DEVK900002',
    ]);

    const context = seen[0] as {
      invocations: Array<{ operation: string; transportRequest?: string }>;
    };
    expect(context.invocations[0]).toMatchObject({
      operation: 'source put',
      transportRequest: 'DEVK900002',
    });
    expect(currentWriteSafetyRuntimeContext()).toBeUndefined();
  });

  it('does not activate runtime context when CLI write safety is unconfigured', async () => {
    const program = createProgram(undefined);
    const seen: unknown[] = [];
    addSourcePut(program, () => {
      seen.push(currentWriteSafetyRuntimeContext());
    });

    await program.parseAsync([
      'node',
      'adt',
      'source',
      'put',
      'ZOBJECT',
      'input.abap',
    ]);

    expect(seen).toEqual([undefined]);
  });

  it('denies activation added by exact boolean input even when ordinary writes are enabled', async () => {
    const program = createProgram(WRITE_POLICY);
    const run = vi.fn();
    addClassWrite(program, run);

    await expect(
      program.parseAsync([
        'node',
        'adt',
        'class',
        'write',
        'ZCL_TEST',
        '--activate',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    expect(run).not.toHaveBeenCalled();
    expect(stderrText(stderr)).toContain('WRITE_SAFETY_ACTIVATION_NOT_ENABLED');
  });

  it('uses exact object type context for explicit deny scopes', async () => {
    const policy = resolveWriteSafetyPolicy({
      readOnly: false,
      allowWrites: true,
      denyObjectTypes: ['CLAS'],
    });
    const program = createProgram(policy);
    const run = vi.fn();
    addSourcePut(program, run);

    await expect(
      program.parseAsync([
        'node',
        'adt',
        'source',
        'put',
        'ZOBJECT',
        'input.abap',
        '--type',
        'CLAS',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    expect(stderrText(stderr)).toContain('WRITE_SAFETY_OBJECT_TYPE_DENIED');
  });

  it('does not treat an unrecognized source type hint as exact object scope', async () => {
    const policy = resolveWriteSafetyPolicy({
      readOnly: false,
      allowWrites: true,
      allowObjectTypes: ['CLAS'],
    });
    const program = createProgram(policy);
    const run = vi.fn();
    addSourcePut(program, run);

    await expect(
      program.parseAsync([
        'node',
        'adt',
        'source',
        'put',
        'ZOBJECT',
        'input.abap',
        '--type',
        'NOT_A_REGISTRY_TYPE',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    expect(run).not.toHaveBeenCalled();
    expect(stderrText(stderr)).toContain('WRITE_SAFETY_OBJECT_TYPE_REQUIRED');
  });

  it('fails closed when package scope is required but only derived/unknown before dispatch', async () => {
    const policy = resolveWriteSafetyPolicy({
      readOnly: false,
      allowWrites: true,
      allowPackagePatterns: ['Z*'],
    });
    const program = createProgram(policy);
    const run = vi.fn();
    addClassWrite(program, run);

    await expect(
      program.parseAsync(['node', 'adt', 'class', 'write', 'ZCL_TEST']),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    expect(stderrText(stderr)).toContain('WRITE_SAFETY_PACKAGE_REQUIRED');
  });

  it('uses exact create package and transport context for scope evaluation', async () => {
    const policy = resolveWriteSafetyPolicy({
      readOnly: false,
      allowWrites: true,
      allowPackagePatterns: ['Z*'],
      denyTransports: ['DEVK900009'],
    });
    const program = createProgram(policy);
    const run = vi.fn();
    addClassCreate(program, run);

    await expect(
      program.parseAsync([
        'node',
        'adt',
        'class',
        'create',
        'ZCL_TEST',
        'description',
        'ZPACKAGE',
        '--transport',
        'DEVK900009',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    expect(stderrText(stderr)).toContain('WRITE_SAFETY_TRANSPORT_DENIED');
  });

  it('classifies auth login as an inventoried local credential mutation', async () => {
    const program = createProgram(WRITE_POLICY);
    const run = vi.fn();
    addAuthLogin(program, run);

    await program.parseAsync(['node', 'adt', 'auth', 'login']);
    expect(run).toHaveBeenCalledTimes(1);

    const strictProgram = createProgram(STRICT_POLICY);
    const strictRun = vi.fn();
    addAuthLogin(strictProgram, strictRun);
    await expect(
      strictProgram.parseAsync(['node', 'adt', 'auth', 'login']),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);
    expect(strictRun).not.toHaveBeenCalled();
  });

  it('allows documented checkin dry-run input as mutation-suppressed', async () => {
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addCheckin(program, run);

    await program.parseAsync([
      'node',
      'adt',
      'checkin',
      './fixture',
      '--dry-run',
    ]);

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('uses exact mixed gCTS config actions for read and write bindings', async () => {
    const readProgram = createProgram(STRICT_POLICY);
    const readRun = vi.fn();
    addGctsConfig(readProgram, readRun);
    await readProgram.parseAsync([
      'node',
      'adt',
      'gcts',
      'config',
      'REPO',
      'list',
    ]);
    expect(readRun).toHaveBeenCalledTimes(1);

    const writeProgram = createProgram(STRICT_POLICY);
    const writeRun = vi.fn();
    addGctsConfig(writeProgram, writeRun);
    await expect(
      writeProgram.parseAsync([
        'node',
        'adt',
        'gcts',
        'config',
        'REPO',
        'set',
        'KEY',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);
    expect(writeRun).not.toHaveBeenCalled();

    const aliasProgram = createProgram(STRICT_POLICY);
    const aliasRun = vi.fn();
    addGctsConfig(aliasProgram, aliasRun);
    await expect(
      aliasProgram.parseAsync([
        'node',
        'adt',
        'gcts',
        'config',
        'REPO',
        'unset',
        'KEY',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);
    expect(aliasRun).not.toHaveBeenCalled();
  });

  it('uses exact mixed CTS tree config read and edit bindings', async () => {
    const readProgram = createProgram(STRICT_POLICY);
    const readRun = vi.fn();
    addCtsTreeConfig(readProgram, readRun);

    await readProgram.parseAsync(['node', 'adt', 'cts', 'tree', 'config']);
    expect(readRun).toHaveBeenCalledTimes(1);

    const editProgram = createProgram(STRICT_POLICY);
    const editRun = vi.fn();
    addCtsTreeConfig(editProgram, editRun);
    await expect(
      editProgram.parseAsync([
        'node',
        'adt',
        'cts',
        'tree',
        'config',
        '--edit',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);
    expect(editRun).not.toHaveBeenCalled();
  });

  it('emits a deterministic JSON denial without echoing object or transport values', async () => {
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addSourcePut(program, run);

    await expect(
      program.parseAsync([
        'node',
        'adt',
        'source',
        'put',
        'ZSECRET_OBJECT',
        'input.abap',
        '--type',
        'CLAS',
        '--transport',
        'DEVK900001',
        '--json',
      ]),
    ).rejects.toSatisfy(isCliWriteSafetyDenialError);

    const text = stderrText(stderr);
    const payload = JSON.parse(text) as {
      error: { code: string; message: string };
      writeSafety: { operation: string; inventoryEntryId?: string };
    };
    expect(payload.error.code).toBe('WRITE_SAFETY_READ_ONLY_MODE');
    expect(payload.writeSafety.operation).toBe('source put');
    expect(payload.writeSafety.inventoryEntryId).toBe(
      'sap.repository.object.write',
    );
    expect(text).not.toContain('ZSECRET_OBJECT');
    expect(text).not.toContain('DEVK900001');
    expect(stdout).not.toHaveBeenCalled();
  });

  it('passes merged global config options to the policy loader for deep commands', async () => {
    const seen: unknown[] = [];
    const program = new Command('adt').option('--config <path>');
    registerCliWriteSafetyBoundary(program, {
      loadPolicy: (command) => {
        seen.push(
          (command.optsWithGlobals() as Record<string, unknown>).config,
        );
        return Promise.resolve(undefined);
      },
    });
    const run = vi.fn();
    program.addCommand(
      new Command('plugin').addCommand(new Command('deep').action(run)),
    );

    await program.parseAsync([
      'node',
      'adt',
      '--config',
      'project.config.ts',
      'plugin',
      'deep',
    ]);

    expect(run).toHaveBeenCalledOnce();
    expect(seen).toEqual(['project.config.ts']);
  });

  it('does not block help output because no command action executes', async () => {
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addProbeCommands(program, run);
    program.exitOverride();
    for (const probe of program.commands) {
      probe.exitOverride();
      for (const child of probe.commands) child.exitOverride();
    }

    await expect(
      program.parseAsync(['node', 'adt', 'probe', 'write', '--help']),
    ).rejects.toMatchObject({ code: 'commander.helpDisplayed' });

    expect(run).not.toHaveBeenCalled();
    expect(stderrText(stderr)).not.toContain('WRITE_SAFETY');
  });

  it('is wired into the real createCLI Commander lifecycle before command side effects', async () => {
    const originalCwd = process.cwd();
    const originalReadOnly = process.env[CLI_WRITE_SAFETY_ENV.readOnly];
    const cwd = mkdtempSync(join(tmpdir(), 'adt-cli-write-safety-'));
    try {
      process.chdir(cwd);
      process.env[CLI_WRITE_SAFETY_ENV.readOnly] = '1';
      const program = await createCLI();

      await expect(
        program.parseAsync([
          'node',
          'adt',
          'source',
          'put',
          'ZSECRET_OBJECT',
          'missing-input.abap',
          '--type',
          'CLAS',
        ]),
      ).rejects.toSatisfy(isCliWriteSafetyDenialError);

      expect(stderrText(stderr)).toContain('WRITE_SAFETY_READ_ONLY_MODE');
    } finally {
      process.chdir(originalCwd);
      if (originalReadOnly === undefined) {
        delete process.env[CLI_WRITE_SAFETY_ENV.readOnly];
      } else {
        process.env[CLI_WRITE_SAFETY_ENV.readOnly] = originalReadOnly;
      }
      rmSync(cwd, { recursive: true, force: true });
    }
  });
});

describe('CLI write-safety invocation adapter', () => {
  async function parseImportTransport(value: string) {
    const command = new Command('transport')
      .argument('<transports>')
      .action(() => undefined);
    const program = new Command('adt');
    program.addCommand(new Command('import').addCommand(command));
    await program.parseAsync(['node', 'adt', 'import', 'transport', value]);
    return cliWriteSafetyInvocations(command);
  }

  async function parseFlowTransports(
    operation: 'checkout' | 'index',
    value: string,
  ) {
    const command = new Command('tr')
      .argument('<transport>')
      .action(() => undefined);
    const program = new Command('adt');
    program.addCommand(
      new Command('flow').addCommand(
        new Command(operation).addCommand(command),
      ),
    );
    await program.parseAsync(['node', 'adt', 'flow', operation, 'tr', value]);
    return cliWriteSafetyInvocations(command);
  }

  it('splits comma-separated import transports into separate exact evaluations', async () => {
    const invocations = await parseImportTransport('DEVK900001, DEVK900002');
    expect(invocations.map((item) => item.transportRequest)).toEqual([
      'DEVK900001',
      'DEVK900002',
    ]);
  });

  it('uses runtime transport normalization for trailing commas, case, and duplicates', async () => {
    const invocations = await parseImportTransport(
      'devk900001, DEVK900001,devk900002,',
    );
    expect(invocations.map((item) => item.transportRequest)).toEqual([
      'DEVK900001',
      'DEVK900002',
    ]);
  });

  it.each(['checkout', 'index'] as const)(
    'splits flow %s transport scope into separate exact evaluations',
    async (operation) => {
      const invocations = await parseFlowTransports(
        operation,
        'DEVK900001, devk900002',
      );
      expect(invocations.map((item) => item.transportRequest)).toEqual([
        'DEVK900001',
        'devk900002',
      ]);
    },
  );

  it('omits abap run package context because recovered classes are unverified', async () => {
    const command = new Command('run')
      .argument('[file]')
      .option('--package <pkg>', 'Package', '$TMP')
      .action(() => undefined);
    const program = new Command('adt');
    program.addCommand(new Command('abap').addCommand(command));
    await program.parseAsync(['node', 'adt', 'abap', 'run', 'snippet.abap']);

    expect(
      cliWriteSafetyInvocations(command).map((item) => item.packageName),
    ).toEqual([undefined]);
  });

  it('uses the runtime-resolved base type for qualified registry fallback hints', async () => {
    const command = new Command('put')
      .argument('<objectName>')
      .argument('<file>')
      .option('--type <type>')
      .action(() => undefined);
    const program = new Command('adt');
    program.addCommand(new Command('source').addCommand(command));
    await program.parseAsync([
      'node',
      'adt',
      'source',
      'put',
      'ZOBJECT',
      'input.abap',
      '--type',
      'clas/sub',
    ]);

    expect(
      cliWriteSafetyInvocations(command).map((item) => item.objectType),
    ).toEqual(['CLAS']);
  });

  it('omits registry type hints that do not resolve through the raw handler input', async () => {
    const command = new Command('put')
      .argument('<objectName>')
      .argument('<file>')
      .option('--type <type>')
      .action(() => undefined);
    const program = new Command('adt');
    program.addCommand(new Command('source').addCommand(command));
    await program.parseAsync([
      'node',
      'adt',
      'source',
      'put',
      'ZOBJECT',
      'input.abap',
      '--type',
      ' CLAS',
    ]);

    expect(
      cliWriteSafetyInvocations(command).map((item) => item.objectType),
    ).toEqual([undefined]);
  });

  it('passes recursive transport-task input effects to the shared evaluator', async () => {
    const release = new Command('release')
      .argument('<transport>')
      .option('--release-all')
      .action(() => undefined);
    const reassign = new Command('reassign')
      .argument('<transport>')
      .argument('<newOwner>')
      .option('--recursive')
      .action(() => undefined);
    const tr = new Command('tr');
    tr.addCommand(release);
    tr.addCommand(reassign);
    const program = new Command('adt');
    program.addCommand(new Command('cts').addCommand(tr));

    await program.parseAsync([
      'node',
      'adt',
      'cts',
      'tr',
      'release',
      'DEVK900001',
      '--release-all',
    ]);
    expect(cliWriteSafetyInvocations(release)[0]?.input).toMatchObject({
      releaseAll: true,
    });

    await program.parseAsync([
      'node',
      'adt',
      'cts',
      'tr',
      'reassign',
      'DEVK900001',
      'NEWOWNER',
      '--recursive',
    ]);
    expect(cliWriteSafetyInvocations(reassign)[0]?.input).toMatchObject({
      recursive: true,
    });
  });

  it('omits loose object type filters and URI-decoupled metadata', async () => {
    const importObject = new Command('object')
      .argument('<objectName>')
      .option('--object-type <type>')
      .action(() => undefined);
    const changesetAdd = new Command('add')
      .option('--object-type <type>')
      .option('--object-uri <uri>')
      .action(() => undefined);
    const program = new Command('adt');
    program.addCommand(new Command('import').addCommand(importObject));
    program.addCommand(new Command('changeset').addCommand(changesetAdd));

    await program.parseAsync([
      'node',
      'adt',
      'import',
      'object',
      'ZOBJECT',
      '--object-type',
      'CLAS',
    ]);
    expect(
      cliWriteSafetyInvocations(importObject)[0]?.objectType,
    ).toBeUndefined();

    await program.parseAsync([
      'node',
      'adt',
      'changeset',
      'add',
      '--object-type',
      'CLAS',
      '--object-uri',
      '/sap/bc/adt/oo/classes/zobject',
    ]);
    expect(
      cliWriteSafetyInvocations(changesetAdd)[0]?.objectType,
    ).toBeUndefined();
  });
});

describe('CLI write-safety audit boundary', () => {
  let stderr: ReturnType<typeof vi.spyOn>;
  let stdout: ReturnType<typeof vi.spyOn>;
  let dir: string;

  beforeEach(() => {
    stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    dir = mkdtempSync(join(tmpdir(), 'adt-cli-write-audit-test-'));
  });

  afterEach(() => {
    stderr.mockRestore();
    stdout.mockRestore();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  function auditEvents(file: string): Record<string, unknown>[] {
    return readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  async function runSourcePut(
    program: Command,
    objectName = 'ZOBJECT',
  ): Promise<void> {
    await program.parseAsync([
      'node',
      'adt',
      'source',
      'put',
      objectName,
      'input.abap',
      '--type',
      'CLAS',
      '--transport',
      'DEVK900002',
    ]);
  }

  it('audits an allowed mutation with exact bounded CLI surface metadata', async () => {
    const file = join(dir, 'audit.jsonl');
    vi.stubEnv(WRITE_SAFETY_AUDIT_LOG_ENV, file);
    const program = createProgram(WRITE_POLICY);
    const run = vi.fn();
    addSourcePut(program, run);

    await runSourcePut(program, 'ZSECRET_OBJECT');

    expect(run).toHaveBeenCalledTimes(1);
    const events = auditEvents(file);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      schemaVersion: WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
      surface: 'cli',
      operation: 'source put',
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED',
      evaluationPoint: 'surface',
      objectType: 'CLAS',
      objectName: 'ZSECRET_OBJECT',
      transportRequest: 'DEVK900002',
      inventoryEntryId: 'sap.repository.object.write',
      unknownOperation: false,
    });
    expect(events[0]?.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
    );
    expect(events[0]).not.toHaveProperty('principal');
    expect(JSON.stringify(events[0])).not.toContain('input.abap');
    expect(stdout).not.toHaveBeenCalled();
  });

  it('audits a deny while keeping stdout clean', async () => {
    const file = join(dir, 'audit.jsonl');
    vi.stubEnv(WRITE_SAFETY_AUDIT_LOG_ENV, file);
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addSourcePut(program, run);

    await expect(runSourcePut(program, 'ZSECRET_OBJECT')).rejects.toSatisfy(
      isCliWriteSafetyDenialError,
    );

    expect(run).not.toHaveBeenCalled();
    const events = auditEvents(file);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      surface: 'cli',
      operation: 'source put',
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_READ_ONLY_MODE',
      evaluationPoint: 'surface',
      objectName: 'ZSECRET_OBJECT',
    });
    expect(stdout).not.toHaveBeenCalled();
    expect(stderrText(stderr)).not.toContain('ZSECRET_OBJECT');
  });

  it('does not audit an ordinary successful read or create the audit file', async () => {
    const file = join(dir, 'audit.jsonl');
    vi.stubEnv(WRITE_SAFETY_AUDIT_LOG_ENV, file);
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addSourceGet(program, run);

    await program.parseAsync([
      'node',
      'adt',
      'source',
      'get',
      'ZOBJECT',
      '--type',
      'CLAS',
    ]);

    expect(run).toHaveBeenCalledTimes(1);
    expect(() => readFileSync(file, 'utf8')).toThrow();
  });

  it('fails closed before the handler when an allowed mutation cannot be audited', async () => {
    vi.stubEnv(
      WRITE_SAFETY_AUDIT_LOG_ENV,
      join(dir, 'missing-parent', 'audit.jsonl'),
    );
    const program = createProgram(WRITE_POLICY);
    const run = vi.fn();
    addSourcePut(program, run);

    await expect(runSourcePut(program)).rejects.toBeInstanceOf(
      WriteSafetyAuditError,
    );

    expect(run).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });

  it('keeps a deny authoritative when its audit event cannot be written', async () => {
    vi.stubEnv(
      WRITE_SAFETY_AUDIT_LOG_ENV,
      join(dir, 'missing-parent', 'audit.jsonl'),
    );
    const program = createProgram(STRICT_POLICY);
    const run = vi.fn();
    addSourcePut(program, run);

    await expect(runSourcePut(program)).rejects.toSatisfy(
      isCliWriteSafetyDenialError,
    );

    expect(run).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
    expect(stderrText(stderr)).toContain('WRITE_SAFETY_READ_ONLY_MODE');
  });

  it('uses a fresh correlation id for separate command invocations', async () => {
    const file = join(dir, 'audit.jsonl');
    vi.stubEnv(WRITE_SAFETY_AUDIT_LOG_ENV, file);
    const firstProgram = createProgram(WRITE_POLICY);
    const secondProgram = createProgram(WRITE_POLICY);
    addSourcePut(firstProgram, vi.fn());
    addSourcePut(secondProgram, vi.fn());

    await runSourcePut(firstProgram);
    await runSourcePut(secondProgram);

    const events = auditEvents(file);
    expect(events).toHaveLength(2);
    expect(events[0]?.correlationId).not.toBe(events[1]?.correlationId);
  });

  it('fails fast for an explicitly empty audit path', () => {
    vi.stubEnv(WRITE_SAFETY_AUDIT_LOG_ENV, '');

    expect(() => createProgram(WRITE_POLICY)).toThrow(
      'ADT_WRITE_SAFETY_AUDIT_LOG must not be empty',
    );
  });
});
