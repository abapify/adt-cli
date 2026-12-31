/**
 * Bundles the ADT CLI (bin/adt-all.ts — with preloaded plugins) into a single
 * minified ESM file with zero runtime dependencies.
 *
 * Dynamic `import()` calls with runtime-computed specifiers (plugin loader,
 * config files) stay dynamic: Node resolves them upward from the installed
 * package, so globally-installed plugins keep working.
 *
 * Not bundled:
 * - react-devtools-core — optional ink peer, only used when devtools are
 *   enabled; stubbed with a no-op.
 * - yoga.wasm — resolved at runtime via import.meta.url; copied next to the
 *   bundle so the relative URL keeps working.
 */

import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';

/**
 * jsonc-parser (dependency of @abapify/adt-services) ships a UMD/CJS main
 * (lib/umd/main.js): its factory is invoked with the runtime `require`, which
 * Bun's bundler cannot inline. The emitted bundle keeps a real
 * `createRequire(import.meta.url)` and the factory's relative
 * `require('./impl/format')` then resolves against dist/ at runtime and throws
 * MODULE_NOT_FOUND. Redirect the resolver to the package's ESM build
 * (lib/esm/main.js) whose static relative imports bundle cleanly.
 */
function resolveJsoncParserEsm(importer: string): string {
  const pkgPath = Bun.resolveSync(
    'jsonc-parser/package.json',
    importer ? dirname(importer) : import.meta.dir,
  );
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { module?: string };
  if (!pkg.module) {
    throw new Error(`jsonc-parser at ${pkgPath} has no "module" entry`);
  }
  return join(dirname(pkgPath), pkg.module);
}

const res = await Bun.build({
  entrypoints: ['../adt-cli/src/bin/adt-all.ts'],
  target: 'node',
  minify: true,
  plugins: [
    {
      name: 'stub-optional-deps',
      setup(build) {
        build.onResolve({ filter: /^react-devtools-core$/ }, () => ({
          path: join(import.meta.dir, 'stubs/react-devtools-core.mjs'),
        }));
        build.onResolve({ filter: /^jsonc-parser$/ }, (args) => ({
          path: resolveJsoncParserEsm(args.importer),
        }));
      },
    },
  ],
});

if (!res.success) {
  for (const log of res.logs) console.error(log);
  process.exit(1);
}

for (const out of res.outputs) {
  await Bun.write('dist/adt.mjs', out);
}

const yogaWasm = Bun.resolveSync(
  'yoga-wasm-web/dist/yoga.wasm',
  import.meta.dir,
);
await Bun.write('dist/yoga.wasm', Bun.file(yogaWasm));
console.log('bundled -> dist/adt.mjs + dist/yoga.wasm');
