import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Packaging regression tests for the single-file dist bundle.
 *
 * Chosen over a full npm pack + install cycle (heavier; the published-tarball
 * smoke is run separately in CI): the entry file inside the tarball is exactly
 * `dist/adt.mjs`, so asserting on the built artifact covers the failure mode.
 *
 * Background: jsonc-parser (dependency of @abapify/adt-services) ships a UMD
 * main whose factory is invoked with the runtime `require`. Bun's bundler kept
 * a real `createRequire(import.meta.url)` in the emitted bundle, so the
 * factory's relative `require('./impl/format')` resolved against dist/ at
 * runtime and crashed on every `adt` invocation (see build.ts for the bundler
 * redirect that fixes it). These tests would have caught that:
 *  1. no un-bundled relative specifiers survive in the emitted file
 *     (AMD dependency arrays / literal relative require calls), and
 *  2. the entry actually runs under Node (`node dist/adt.mjs --version`).
 */

const distEntry = fileURLToPath(new URL('../dist/adt.mjs', import.meta.url));

describe('adt dist bundle', () => {
  it('does not contain un-bundled relative requires (UMD survivors)', () => {
    const source = readFileSync(distEntry, 'utf8');

    // UMD/AMD dependency arrays naming relative modules, e.g.
    // define(["require","exports","./impl/format", ...], factory)
    const amdRelative = source.match(
      /define\(\s*\[[^\]]*['"]\.\.?\/[^'"]*['"][^\]]*\]/g,
    );

    // Literal relative require calls, e.g. require("./impl/format")
    const requireRelative = source.match(
      /require\(\s*['"]\.\.?\/[^'"]*['"]\s*\)/g,
    );

    expect(amdRelative, 'AMD arrays with relative specifiers').toEqual(null);
    expect(requireRelative, 'relative require calls').toEqual(null);
  });

  it('runs under Node (node dist/adt.mjs --version)', () => {
    const child = spawnSync(process.execPath, [distEntry, '--version'], {
      encoding: 'utf8',
      timeout: 60_000,
    });

    if (child.error || child.status === null) {
      throw new Error(
        'packaging test child process timed out or failed to spawn: ' +
          (child.error?.message ?? 'no stderr'),
      );
    }

    expect(child.status, child.stderr).toBe(0);
    expect(child.stdout).toMatch(/^\d+\.\d+\.\d+/);
  });
});
