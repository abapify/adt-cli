import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  CliCommandPlugin,
  CliContext,
  CliLogger,
} from '@abapify/adt-plugin';
import { gctsCommand } from '../src/lib/commands/gcts';

type BranchMutationCall = readonly [
  rid: string,
  current: string,
  target: string,
];

function subcommand(command: CliCommandPlugin, name: string): CliCommandPlugin {
  const found = command.subcommands?.find(
    (candidate) => candidate.name === name,
  );
  assert.ok(found, `missing subcommand ${name}`);
  return found;
}

function executable(command: CliCommandPlugin) {
  assert.ok(command.execute, `missing execute for ${command.name}`);
  return command.execute;
}

const logger: CliLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

interface FakeGctsClient {
  client: unknown;
  checkoutCalls: BranchMutationCall[];
  switchCalls: BranchMutationCall[];
}

function fakeClient(input: {
  branch?: string;
  repositoryError?: Error;
}): FakeGctsClient {
  const checkoutCalls: BranchMutationCall[] = [];
  const switchCalls: BranchMutationCall[] = [];
  const client = {
    adt: {
      gcts: {
        repository: {
          async get() {
            if (input.repositoryError) throw input.repositoryError;
            return { result: { branch: input.branch } };
          },
          async checkout(rid: string, current: string, target: string) {
            checkoutCalls.push([rid, current, target]);
            return {};
          },
        },
        branches: {
          async switch(rid: string, current: string, target: string) {
            switchCalls.push([rid, current, target]);
            return {};
          },
        },
      },
    },
  };
  return { client, checkoutCalls, switchCalls };
}

function context(client: unknown): CliContext {
  return {
    cwd: process.cwd(),
    config: {},
    logger,
    getAdtClient: async () => client,
  };
}

describe('gCTS CLI branch mutation current-branch resolution', () => {
  it('propagates checkout repository auto-detection failure before mutation', async () => {
    const repositoryError = new Error('repository lookup failed');
    const fake = fakeClient({ repositoryError });
    const repo = subcommand(gctsCommand, 'repo');
    const checkout = executable(subcommand(repo, 'checkout'));

    await assert.rejects(
      checkout(
        { rid: 'example-repo', branch: 'feature', json: true },
        context(fake.client),
      ),
      /repository lookup failed/,
    );
    assert.deepEqual(fake.checkoutCalls, []);
  });

  it('propagates switch repository auto-detection failure before mutation', async () => {
    const repositoryError = new Error('repository lookup failed');
    const fake = fakeClient({ repositoryError });
    const branch = subcommand(gctsCommand, 'branch');
    const switchCommand = executable(subcommand(branch, 'switch'));

    await assert.rejects(
      switchCommand(
        { rid: 'example-repo', target: 'feature', json: true },
        context(fake.client),
      ),
      /repository lookup failed/,
    );
    assert.deepEqual(fake.switchCalls, []);
  });

  it('treats an empty auto-detected branch as missing and uses main', async () => {
    const fake = fakeClient({ branch: '' });
    const repo = subcommand(gctsCommand, 'repo');
    const branch = subcommand(gctsCommand, 'branch');
    const checkout = executable(subcommand(repo, 'checkout'));
    const switchCommand = executable(subcommand(branch, 'switch'));
    const originalLog = console.log;
    console.log = () => undefined;
    try {
      await checkout(
        { rid: 'example-repo', branch: 'feature-checkout', json: true },
        context(fake.client),
      );
      await switchCommand(
        { rid: 'example-repo', target: 'feature-switch', json: true },
        context(fake.client),
      );
    } finally {
      console.log = originalLog;
    }

    assert.deepEqual(fake.checkoutCalls, [
      ['example-repo', 'main', 'feature-checkout'],
    ]);
    assert.deepEqual(fake.switchCalls, [
      ['example-repo', 'main', 'feature-switch'],
    ]);
  });
});
