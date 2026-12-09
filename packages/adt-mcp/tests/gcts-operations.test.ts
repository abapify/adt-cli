import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  executeGctsCheckoutBranch,
  executeGctsCommit,
  executeGctsDeleteBranch,
  executeGctsPush,
  executeGctsSwitchBranch,
} from '../src/lib/tools/gcts-operations';
import type { ToolContext } from '../src/lib/types';

type BranchMutationCall = readonly [
  rid: string,
  current: string,
  target: string,
];
type CommitCall = readonly [rid: string, body: unknown];

interface FakeGctsClient {
  client: AdtClient;
  checkoutCalls: BranchMutationCall[];
  switchCalls: BranchMutationCall[];
  pushCalls: string[];
  deleteBranchCalls: readonly [string, string][];
  commitCalls: CommitCall[];
}

function fakeClient(input: {
  branch?: string;
  repositoryError?: Error;
}): FakeGctsClient {
  const checkoutCalls: BranchMutationCall[] = [];
  const switchCalls: BranchMutationCall[] = [];
  const pushCalls: string[] = [];
  const deleteBranchCalls: [string, string][] = [];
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
            return { result: 'checked-out' };
          },
          async push(rid: string) {
            pushCalls.push(rid);
            return { result: 'pushed' };
          },
        },
        branches: {
          async switch(rid: string, current: string, target: string) {
            switchCalls.push([rid, current, target]);
            return { result: 'switched' };
          },
          async delete(rid: string, name: string) {
            deleteBranchCalls.push([rid, name]);
            return { result: 'deleted' };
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
  } as unknown as AdtClient;
  return {
    client,
    checkoutCalls,
    switchCalls,
    pushCalls,
    deleteBranchCalls,
    commitCalls,
  };
}

function context(client: AdtClient): ToolContext {
  return { getClient: () => client };
}

function resultText(result: {
  content: Array<{ type: 'text'; text: string }>;
}): string {
  return result.content[0]?.text ?? '';
}

describe('shared gCTS branch mutation operations', () => {
  it('propagates checkout repository auto-detection failure before mutation', async () => {
    const repositoryError = new Error('repository lookup failed');
    const fake = fakeClient({ repositoryError });

    const result = await executeGctsCheckoutBranch(
      context(fake.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        branch: 'feature',
      },
      {},
    );

    assert.equal(result.isError, true);
    assert.match(
      resultText(result),
      /^gcts_checkout_branch failed: repository lookup failed/,
    );
    assert.deepEqual(fake.checkoutCalls, []);
  });

  it('propagates switch repository auto-detection failure before mutation', async () => {
    const repositoryError = new Error('repository lookup failed');
    const fake = fakeClient({ repositoryError });

    const result = await executeGctsSwitchBranch(
      context(fake.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        target: 'feature',
      },
      {},
    );

    assert.equal(result.isError, true);
    assert.match(
      resultText(result),
      /^gcts_switch_branch failed: repository lookup failed/,
    );
    assert.deepEqual(fake.switchCalls, []);
  });

  it('treats an empty auto-detected branch as missing and uses main', async () => {
    const fake = fakeClient({ branch: '' });

    const checkout = await executeGctsCheckoutBranch(
      context(fake.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        branch: 'feature-checkout',
      },
      {},
    );
    const switched = await executeGctsSwitchBranch(
      context(fake.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        target: 'feature-switch',
      },
      {},
    );

    assert.equal(checkout.isError, undefined);
    assert.equal(switched.isError, undefined);
    assert.deepEqual(fake.checkoutCalls, [
      ['example-repo', 'main', 'feature-checkout'],
    ]);
    assert.deepEqual(fake.switchCalls, [
      ['example-repo', 'main', 'feature-switch'],
    ]);
  });

  it.each(['', '..', '%2e%2e', 'example/repo', 'example\\repo'])(
    'rejects traversal-like push repository id %j before client resolution',
    async (rid) => {
      const fake = fakeClient({});
      let clientResolutions = 0;
      const ctx: ToolContext = {
        getClient: () => {
          clientResolutions += 1;
          return fake.client;
        },
      };

      const result = await executeGctsPush(
        ctx,
        { baseUrl: 'http://example.test', rid },
        {},
      );

      assert.equal(result.isError, true);
      assert.ok(
        resultText(result).startsWith('gcts_push failed: gCTS repository id'),
      );
      assert.equal(clientResolutions, 0);
      assert.deepEqual(fake.pushCalls, []);
    },
  );

  it.each([
    '',
    '..',
    '../../victim',
    '%2e%2e',
    '..\\..\\victim',
    'feature/../victim',
    'feature//victim',
  ])(
    'rejects traversal-like delete branch name %j before client resolution',
    async (name) => {
      const fake = fakeClient({});
      let clientResolutions = 0;
      const ctx: ToolContext = {
        getClient: () => {
          clientResolutions += 1;
          return fake.client;
        },
      };

      const result = await executeGctsDeleteBranch(
        ctx,
        { baseUrl: 'http://example.test', rid: 'example-repo', name },
        {},
      );

      assert.equal(result.isError, true);
      assert.ok(
        resultText(result).startsWith(
          'gcts_delete_branch failed: gCTS branch name',
        ),
      );
      assert.equal(clientResolutions, 0);
      assert.deepEqual(fake.deleteBranchCalls, []);
    },
  );

  it('invokes exact repository push and branch delete contract methods with full result serialization', async () => {
    const fake = fakeClient({});

    const pushed = await executeGctsPush(
      context(fake.client),
      { baseUrl: 'http://example.test', rid: 'example-repo' },
      {},
    );
    const deleted = await executeGctsDeleteBranch(
      context(fake.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        name: 'feature-delete',
      },
      {},
    );

    assert.equal(pushed.isError, undefined);
    assert.equal(deleted.isError, undefined);
    assert.deepEqual(fake.pushCalls, ['example-repo']);
    assert.deepEqual(fake.deleteBranchCalls, [
      ['example-repo', 'feature-delete'],
    ]);
    assert.deepEqual(JSON.parse(resultText(pushed)), { result: 'pushed' });
    assert.deepEqual(JSON.parse(resultText(deleted)), { result: 'deleted' });
  });
});

describe('shared gCTS commit operation target validation', () => {
  it.each([
    {
      label: 'non-empty corrnr and devc',
      input: { corrnr: 'DEVK900001', devc: 'ZMOCK_PKG' },
    },
    {
      label: 'explicitly empty corrnr with devc',
      input: { corrnr: '', devc: 'ZMOCK_PKG' },
    },
    {
      label: 'corrnr with explicitly empty devc',
      input: { corrnr: 'DEVK900001', devc: '' },
    },
  ])('rejects $label before client resolution', async ({ input }) => {
    const fake = fakeClient({});
    let clientResolutions = 0;
    const ctx: ToolContext = {
      getClient: () => {
        clientResolutions += 1;
        return fake.client;
      },
    };

    const result = await executeGctsCommit(
      ctx,
      { baseUrl: 'http://example.test', rid: 'example-repo', ...input },
      {},
    );

    assert.equal(result.isError, true);
    assert.equal(
      resultText(result),
      'gcts_commit failed: corrnr and devc are mutually exclusive',
    );
    assert.equal(clientResolutions, 0);
    assert.deepEqual(fake.commitCalls, []);
  });

  it('preserves corrnr-only TRANSPORT commit input and default message', async () => {
    const fake = fakeClient({});

    const result = await executeGctsCommit(
      context(fake.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        corrnr: 'DEVK900001',
      },
      {},
    );

    assert.equal(result.isError, undefined);
    assert.deepEqual(fake.commitCalls, [
      [
        'example-repo',
        {
          message: 'Transport DEVK900001',
          autoPush: 'true',
          objects: [{ object: 'DEVK900001', type: 'TRANSPORT' }],
        },
      ],
    ]);
    assert.deepEqual(JSON.parse(resultText(result)), { result: 'committed' });
  });

  it('preserves devc-only uppercase FULL_PACKAGE commit input and default message', async () => {
    const fake = fakeClient({});

    const result = await executeGctsCommit(
      context(fake.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        devc: 'zmock_pkg',
      },
      {},
    );

    assert.equal(result.isError, undefined);
    assert.deepEqual(fake.commitCalls, [
      [
        'example-repo',
        {
          message: 'Export package ZMOCK_PKG',
          autoPush: 'true',
          objects: [{ object: 'ZMOCK_PKG', type: 'FULL_PACKAGE' }],
        },
      ],
    ]);
  });

  it('preserves rid fallback FULL_PACKAGE commit input and default message', async () => {
    const fake = fakeClient({});

    const result = await executeGctsCommit(
      context(fake.client),
      { baseUrl: 'http://example.test', rid: 'example-repo' },
      {},
    );

    assert.equal(result.isError, undefined);
    assert.deepEqual(fake.commitCalls, [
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

  it('preserves pre-existing single empty selector behavior', async () => {
    const emptyCorrnr = fakeClient({});
    const emptyDevc = fakeClient({});

    const corrnrResult = await executeGctsCommit(
      context(emptyCorrnr.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        corrnr: '',
      },
      {},
    );
    const devcResult = await executeGctsCommit(
      context(emptyDevc.client),
      {
        baseUrl: 'http://example.test',
        rid: 'example-repo',
        devc: '',
      },
      {},
    );

    assert.equal(corrnrResult.isError, undefined);
    assert.equal(devcResult.isError, undefined);
    assert.deepEqual(emptyCorrnr.commitCalls[0]?.[1], {
      message: 'Export package EXAMPLE-REPO',
      autoPush: 'true',
      objects: [{ object: 'EXAMPLE-REPO', type: 'FULL_PACKAGE' }],
    });
    assert.deepEqual(emptyDevc.commitCalls[0]?.[1], {
      message: 'Export package ',
      autoPush: 'true',
      objects: [{ object: '', type: 'FULL_PACKAGE' }],
    });
  });
});
