import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'vitest';
import { resolveMountedSecretPath } from '../src/mounted-secret.js';

test('preserves absolute mounted secret paths outside the working directory', () => {
  for (const secretFile of [
    '/run/secrets/token',
    '/run/secrets/..token',
    '/run/secrets/foo..',
  ]) {
    const resolved = resolveMountedSecretPath(
      secretFile,
      'Mounted secret file path',
    );
    assert.strictEqual(resolved, path.resolve(secretFile));
    assert.ok(path.isAbsolute(resolved));
  }
});

test('preserves legacy root-relative resolution for relative mounted secret paths', () => {
  const root = path.parse(process.cwd()).root;
  for (const secretFile of ['mounted-secret', '..token', 'foo..']) {
    assert.strictEqual(
      resolveMountedSecretPath(secretFile, 'Mounted secret file path'),
      path.resolve(root, secretFile),
    );
  }
});

test('rejects exact traversal segments in relative and absolute paths', () => {
  for (const secretFile of [
    '..',
    '../token',
    'mounted/../token',
    '/run/secrets/../token',
    'C:\\secrets\\..\\token',
  ]) {
    assert.throws(
      () => resolveMountedSecretPath(secretFile, 'Mounted secret file path'),
      (error: unknown) =>
        error instanceof Error &&
        error.message ===
          'Mounted secret file path must not contain path traversal segments',
    );
  }
});
