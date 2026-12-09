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
type CommitCall = readonly [rid: string, body: unknown];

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
  commitCalls: CommitCall[];
}

function fakeClient(input: {
  branch?: string;
  repositoryError?: Error;
}): FakeGctsClient {
  const checkoutCalls: BranchMutationCall[] = [];
  const switchCalls: BranchMutationCall[] = [];
  const commitCalls: CommitCall[] = [];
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
        commits: {
          async commit(rid: string, body: unknown) {
            commitCalls.push([rid, body]);
            return { result: 'committed' };
          },
        },
      },
    },
  };
  return { client, checkoutCalls, switchCalls, commitCalls };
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

describe('gCTS CLI commit target validation', () => {
  it('rejects corrnr together with devc before client creation or commit contract invocation', async () => {
    const commit = executable(subcommand(gctsCommand, 'commit'));
    const cases = [
      { corrnr: 'DEVK900001', devc: 'ZMOCK_PKG' },
      { corrnr: '', devc: 'ZMOCK_PKG' },
      { corrnr: 'DEVK900001', devc: '' },
    ];

    for (const input of cases) {
      const fake = fakeClient({});
      let clientCreations = 0;
      const ctx: CliContext = {
        ...context(fake.client),
        getAdtClient: async () => {
          clientCreations += 1;
          return fake.client;
        },
      };

      await assert.rejects(
        commit({ rid: 'example-repo', ...input, json: true }, ctx),
        /--corrnr and --devc are mutually exclusive/,
      );
      assert.equal(clientCreations, 0);
      assert.deepEqual(fake.commitCalls, []);
    }
  });

  it('preserves corrnr-only, devc-only, and rid-fallback commit request bodies', async () => {
    const fake = fakeClient({});
    const commit = executable(subcommand(gctsCommand, 'commit'));

    await commit(
      { rid: 'example-repo', corrnr: 'DEVK900001', json: false },
      context(fake.client),
    );
    await commit(
      { rid: 'example-repo', devc: 'zmock_pkg', json: false },
      context(fake.client),
    );
    await commit({ rid: 'example-repo', json: false }, context(fake.client));

    assert.deepEqual(fake.commitCalls, [
      [
        'example-repo',
        {
          message: 'Transport DEVK900001',
          autoPush: 'true',
          objects: [{ object: 'DEVK900001', type: 'TRANSPORT' }],
        },
      ],
      [
        'example-repo',
        {
          message: 'Export package ZMOCK_PKG',
          autoPush: 'true',
          objects: [{ object: 'ZMOCK_PKG', type: 'FULL_PACKAGE' }],
        },
      ],
      [
        'example-repo',
        {
          message: 'Export package EXAMPLE-REPO',
          autoPush: 'true',
          objects: [{ object: 'EXAMPLE-REPO', type: 'FULL_PACKAGE' }],
        },
      ],
    ]);
  });

  it('rejects explicitly empty single selectors before client creation', async () => {
    const commit = executable(subcommand(gctsCommand, 'commit'));
    const cases = [
      {
        input: { corrnr: '' },
        message: '--corrnr must not be empty when supplied',
      },
      {
        input: { devc: '' },
        message: '--devc must not be empty when supplied',
      },
    ];

    for (const { input, message } of cases) {
      const fake = fakeClient({});
      let clientCreations = 0;
      const ctx: CliContext = {
        ...context(fake.client),
        getAdtClient: async () => {
          clientCreations += 1;
          return fake.client;
        },
      };

      await assert.rejects(
        commit({ rid: 'example-repo', ...input, json: true }, ctx),
        { message },
      );
      assert.equal(clientCreations, 0);
      assert.deepEqual(fake.commitCalls, []);
    }
  });
});
