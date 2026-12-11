import { describe, expect, it } from 'vitest';
import { repository } from '../src/adt/gcts/repository';
import { branches } from '../src/adt/gcts/branches';
import { config } from '../src/adt/gcts/config';

const RID = 'example-repo';

describe('gCTS path safety', () => {
  it.each(['', '..', '%2e%2e', '%2E', 'example/repo', 'example\\repo'])(
    'rejects unsafe repository id %j before constructing a path',
    (rid) => {
      expect(() => repository.push(rid)).toThrow(/gCTS repository id/);
    },
  );

  it.each([
    '..',
    '../victim',
    'feature/../victim',
    '%2e%2e',
    'feature/%2E%2E/x',
    'feature//x',
    '..\\..\\victim',
    'feature\\x',
  ])('rejects unsafe branch name %j before constructing a path', (name) => {
    expect(() => branches.delete(RID, name)).toThrow(/gCTS branch name/);
  });

  it('preserves slash-bearing branch hierarchy while encoding branch segments', () => {
    expect(branches.delete(RID, 'feature/a b').path).toBe(
      `/sap/bc/cts_abapvcs/repository/${RID}/branches/feature/a%20b`,
    );
    expect(branches.delete(RID, 'feature/old').path).toBe(
      `/sap/bc/cts_abapvcs/repository/${RID}/branches/feature/old`,
    );
  });

  it('marks mutation-shaped GET operations as non-retryable transport metadata', () => {
    for (const descriptor of [
      repository.pull(RID),
      repository.push(RID),
      repository.checkout(RID, 'main', 'feature'),
      branches.switch(RID, 'main', 'feature'),
    ]) {
      expect(descriptor.method).toBe('GET');
      expect(descriptor.metadata).toMatchObject({ retryTransient: false });
    }
  });

  it('encodes repository and config-key values as single path segments', () => {
    expect(repository.push('repo id').path).toBe(
      '/sap/bc/cts_abapvcs/repository/repo%20id/push',
    );
    expect(config.get(RID, 'VCS USER').path).toBe(
      `/sap/bc/cts_abapvcs/repository/${RID}/config/VCS%20USER`,
    );
    expect(() => config.get(RID, '..')).toThrow(/gCTS config key/);
    expect(() => config.get(RID, 'key/segment')).toThrow(/gCTS config key/);
  });
});
