#!/usr/bin/env tsx
/**
 * Scripted CLI workflow demo using the fixture-backed mock ADT server.
 *
 * This runner intentionally uses fixture/mock evidence only. It never reads or
 * mutates the caller's real ~/.adt state: every CLI child process receives an
 * isolated temporary HOME and runs in an isolated temporary workspace.
 */

import { spawn } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
  copyFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMockAdtServer } from '../packages/adt-fixtures/src/index';

interface CliStep {
  title: string;
  command: string[];
}

interface CapturedStep extends CliStep {
  exitCode: number;
  stdout: string;
  stderr: string;
}

interface DemoResult {
  transcript: string;
  rawTranscript: string;
  steps: CapturedStep[];
  requests: string[];
  workspace: string;
  home: string;
  port: number;
}

interface NormalizationControls {
  port: number;
  workspace: string;
  home: string;
}

interface NormalizeTextInput {
  value: string;
  controls: NormalizationControls;
}

interface NormalizeValueInput {
  value: string;
}

interface IsolatedEnvironmentInput {
  home: string;
}

interface DemoConfigInput {
  workspace: string;
  port: number;
}

interface DifferenceInput {
  expected: string;
  actual: string;
}

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const CLI_BIN = path.join(REPO_ROOT, 'packages/adt-cli/dist/bin/adt.mjs');
const CANONICAL_TRANSCRIPT = path.join(
  REPO_ROOT,
  'website/static/demo/cli-workflow-demo.transcript.md',
);
const RUN_OUTPUT_DIR = path.join(REPO_ROOT, 'tmp/cli-workflow-demo');
const GENERATED_TRANSCRIPT = path.join(RUN_OUTPUT_DIR, 'transcript.md');
const RAW_TRANSCRIPT = path.join(RUN_OUTPUT_DIR, 'raw-transcript.md');
const ACTUAL_CHECK_TRANSCRIPT = path.join(
  RUN_OUTPUT_DIR,
  'check-actual-transcript.md',
);

const STEPS: CliStep[] = [
  {
    title: '1. Authenticate to the mock system',
    command: ['auth', 'login', '--sid', 'MOCK', '--config', 'adt.config.js'],
  },
  {
    title: '2. Search for the fixture program',
    command: ['search', 'ZTEST_PROGRAM', '--config', 'adt.config.js'],
  },
  {
    title: '3. Read the fixture program source',
    command: [
      'source',
      'get',
      'ZTEST_PROGRAM',
      '--type',
      'PROG',
      '--config',
      'adt.config.js',
    ],
  },
  {
    title: '4. Check out the fixture program',
    command: [
      'checkout',
      'program',
      'ZTEST_PROGRAM',
      'out',
      '--config',
      'adt.config.js',
    ],
  },
  {
    title: '5. Diff the checked-out program against the fixture server',
    command: [
      'diff',
      'out/src/ztest_program.prog.xml',
      '--no-color',
      '--config',
      'adt.config.js',
    ],
  },
];

function usage(): string {
  return `Usage: scripts/demo-cli-workflow.sh [--check|--update]

Modes:
  (default)  Run the demo and write tmp/cli-workflow-demo/transcript.md
  --check    Run the demo and compare normalized evidence with the checked-in transcript
  --update   Run the demo and refresh website/static/demo/cli-workflow-demo.transcript.md
`;
}

function commandText(step: CliStep): string {
  return `adt ${step.command.join(' ')}`;
}

function normalizeText(input: NormalizeTextInput): string {
  const { value, controls } = input;
  return value
    .replaceAll(`127.0.0.1:${controls.port}`, '127.0.0.1:<EPHEMERAL_PORT>')
    .replaceAll(`localhost:${controls.port}`, 'localhost:<EPHEMERAL_PORT>')
    .replaceAll(controls.home, '<DEMO_HOME>')
    .replaceAll(controls.workspace, '<DEMO_WORKSPACE>')
    .replaceAll(REPO_ROOT, '<REPO_ROOT>');
}

const TRANSCRIPT_FENCE = '`'.repeat(3);
const TRANSCRIPT_FENCE_TEXT = `${TRANSCRIPT_FENCE}text`;

function renderTranscript(
  result: Omit<DemoResult, 'transcript' | 'rawTranscript'>,
  normalized: boolean,
): string {
  const normalize = (input: NormalizeValueInput): string =>
    normalized
      ? normalizeText({
          value: input.value,
          controls: {
            port: result.port,
            workspace: result.workspace,
            home: result.home,
          },
        })
      : input.value;

  const sections = result.steps.map((step) => {
    const stdout = normalize({ value: step.stdout });
    const stderr = normalize({ value: step.stderr });
    return `## ${step.title}

**Command:** \`${commandText(step)}\`  
**Exit code:** ${step.exitCode}

**stdout**

${TRANSCRIPT_FENCE_TEXT}
${stdout.trimEnd() || '(empty)'}
${TRANSCRIPT_FENCE}

**stderr**

${TRANSCRIPT_FENCE_TEXT}
${stderr.trimEnd() || '(empty)'}
${TRANSCRIPT_FENCE}
`;
  });

  const requestLines = result.requests
    .map((request, index) => `${index + 1}. \`${request}\``)
    .join('\n');

  return `# Scripted CLI workflow demo transcript — fixture/mock evidence

> **Evidence boundary:** every command below is real CLI execution against the
> repository's fixture-backed mock ADT server. This is **not** live SAP or BTP
> evidence. \`MOCK\`, \`TESTUSER\`, \`MOCK_PASSWORD\`, and \`ZTEST_PROGRAM\` are
> fixture identities only. The mock session endpoint accepts the fixture login
> without password verification, so the auth step covers CLI session/config flow
> rather than credential validation semantics.
>
> Dynamic local values are normalized as \`<EPHEMERAL_PORT>\`,
> \`<DEMO_WORKSPACE>\`, \`<DEMO_HOME>\`, and \`<REPO_ROOT>\` when this transcript
> is checked in.
> Regenerate it with \`scripts/demo-cli-workflow.sh --update\` or verify it
> with \`scripts/demo-cli-workflow.sh --check\`.

${sections.join('\n')}
## Fixture HTTP request trace

These server-side request paths corroborate that the CLI commands reached the
mock ADT routes. They contain no credentials and no live SAP hostnames.

${requestLines}
`;
}

function isolatedEnv(input: IsolatedEnvironmentInput): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/local/bin:/usr/bin:/bin',
    HOME: input.home,
    TMPDIR: tmpdir(),
    LANG: 'C.UTF-8',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    TERM: 'dumb',
    CI: '1',
  };
}

async function runCli(
  step: CliStep,
  options: { cwd: string; home: string },
): Promise<CapturedStep> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_BIN, ...step.command], {
      cwd: options.cwd,
      env: isolatedEnv({ home: options.home }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      const exitCode = code ?? 1;
      const captured = { ...step, exitCode, stdout, stderr };
      if (exitCode === 0) {
        resolve(captured);
        return;
      }
      reject(
        new Error(
          `${commandText(step)} exited with ${exitCode}\nstdout:\n${stdout}\nstderr:\n${stderr}`,
        ),
      );
    });
  });
}

async function writeDemoConfig(input: DemoConfigInput): Promise<void> {
  const { workspace, port } = input;
  const config = {
    destinations: {
      MOCK: {
        type: '@abapify/adt-auth/plugins/basic',
        options: {
          url: `http://127.0.0.1:${port}`,
          username: 'TESTUSER',
          password: 'MOCK_PASSWORD',
        },
      },
    },
    commands: ['@abapify/adt-diff/commands/diff'],
  };
  await writeFile(
    path.join(workspace, 'package.json'),
    `${JSON.stringify({ type: 'module' }, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    path.join(workspace, 'adt.config.js'),
    `export default ${JSON.stringify(config, null, 2)};\n`,
    'utf8',
  );
}

async function runDemo(): Promise<DemoResult> {
  const mock = createMockAdtServer();
  const { port } = await mock.start();
  let workspace: string | undefined;

  try {
    workspace = await mkdtemp(path.join(tmpdir(), 'adt-cli-workflow-demo-'));
    const home = path.join(workspace, 'home');
    await mkdir(home, { recursive: true, mode: 0o700 });
    await writeDemoConfig({ workspace, port });
    const steps: CapturedStep[] = [];
    for (const step of STEPS) {
      steps.push(await runCli(step, { cwd: workspace, home }));
    }

    const requests = mock.requests.map(
      (request) => `${request.method} ${request.url}`,
    );
    const base = { steps, requests, workspace, home, port };
    return {
      ...base,
      transcript: renderTranscript(base, true),
      rawTranscript: renderTranscript(base, false),
    };
  } finally {
    try {
      await mock.stop();
    } finally {
      if (workspace !== undefined) {
        await rm(workspace, { recursive: true, force: true });
      }
    }
  }
}

function firstDifference(input: DifferenceInput): string {
  const expectedLines = input.expected.split('\n');
  const actualLines = input.actual.split('\n');
  const count = Math.max(expectedLines.length, actualLines.length);
  for (let index = 0; index < count; index += 1) {
    if (expectedLines[index] !== actualLines[index]) {
      return [
        `first difference at line ${index + 1}:`,
        `expected: ${expectedLines[index] ?? '(missing)'}`,
        `actual:   ${actualLines[index] ?? '(missing)'}`,
      ].join('\n');
    }
  }
  return 'outputs differ only in trailing content';
}

async function writeRunOutputs(result: DemoResult): Promise<void> {
  await mkdir(RUN_OUTPUT_DIR, { recursive: true });
  await writeFile(GENERATED_TRANSCRIPT, result.transcript, 'utf8');
  await writeFile(RAW_TRANSCRIPT, result.rawTranscript, 'utf8');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage());
    return;
  }
  const check = args.includes('--check');
  const update = args.includes('--update');
  if (check && update) {
    throw new Error('Choose only one of --check or --update');
  }

  const result = await runDemo();
  await writeRunOutputs(result);

  if (update) {
    await mkdir(path.dirname(CANONICAL_TRANSCRIPT), { recursive: true });
    await copyFile(GENERATED_TRANSCRIPT, CANONICAL_TRANSCRIPT);
    console.log(`Updated checked-in transcript: ${CANONICAL_TRANSCRIPT}`);
    return;
  }

  if (check) {
    await writeFile(ACTUAL_CHECK_TRANSCRIPT, result.transcript, 'utf8');
    let expected: string;
    try {
      expected = await readFile(CANONICAL_TRANSCRIPT, 'utf8');
    } catch (error) {
      throw new Error(
        `Checked-in transcript is missing at ${CANONICAL_TRANSCRIPT}. Run scripts/demo-cli-workflow.sh --update first.`,
        { cause: error },
      );
    }
    if (expected !== result.transcript) {
      console.error('CLI workflow demo transcript drift detected.');
      console.error(firstDifference({ expected, actual: result.transcript }));
      console.error(`Actual transcript: ${ACTUAL_CHECK_TRANSCRIPT}`);
      console.error(`Expected transcript: ${CANONICAL_TRANSCRIPT}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `CLI workflow demo check passed (${result.steps.length}/${STEPS.length} steps executed against fixture mock server).`,
    );
    return;
  }

  console.log(`CLI workflow demo completed against fixture/mock evidence.`);
  console.log(`Normalized transcript: ${GENERATED_TRANSCRIPT}`);
  console.log(`Raw transcript: ${RAW_TRANSCRIPT}`);
  console.log(`Run with --check to compare against the checked-in transcript.`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
