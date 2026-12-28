# Fresh-Worktree Testing Recipe

How to get a green test run in a freshly created git worktree of this
repository — the verified practice from convoy/worktree sessions.

## The recipe

From the worktree root:

```bash
# 1. Install dependencies (frozen lockfile; upstream registry override —
#    see gotcha 2 below)
npm_config_registry=https://registry.npmjs.org bun install --frozen-lockfile

# 2. Build the dependency chain first (nx builds `^build` deps per project)
bunx nx run-many -t build

# 3. Test the packages you touched — the Vitest plugin infers the `test`
#    target for packages with a vitest config (verified for `adk` and
#    `adt-services`; deps built first). `adt-fixtures` is a data-only
#    package with no test target, so listing it is harmless but runs
#    nothing.
bunx nx run-many -t test -p adk adt-services adt-fixtures
```

To run a single test file directly (package-local vitest config):

```bash
cd packages/adk
bunx vitest run tests/authorization-default-load.test.ts
```

Note: `nx run-many -t test -p <pkgs>` already builds each target's
dependencies (`dependsOn: ["^build"]`), so step 2 is only needed when you
want the whole chain built once up front, or when a test target needs
artifacts from packages it does not declare. A stale Nx cache can replay
an old failure after the environment changed — re-run with
`--skip-nx-cache` before debugging the code.

## Gotchas hit in practice

1. **`node_modules` is absent.** A fresh worktree shares the git objects
   but not installed dependencies, and the Nx vitest plugin fails to load
   before any `nx`/`vitest` invocation. Always run the install first;
   expect the first nx run to be cache-cold (`.nx/` is per-checkout).
2. **Registry 403/404 on some versions.** A user-global registry config or
   a scoped `.npmrc` entry (this repo pins `@abapify` to GitHub Packages)
   can fail installs when a mirror serves a curated subset of the registry
   — quarantined versions may 403 or vanish from metadata entirely.
   Override the registry for the install:
   `npm_config_registry=https://registry.npmjs.org bun install --frozen-lockfile`.
   If a locked version is unavailable upstream too, downgrade the lockfile
   entry to the nearest available version — never widen `package.json`
   ranges ad hoc.
3. **Nx project names are short.** Targets run per project name — `adk`,
   `adt-flow`, `adt-services`, `adt-aunit` — not the npm scope (`-p adk`
   works, `-p @abapify/adk` does not). Targets are inferred by Nx plugins
   (Vitest/tsdown); packages do not need explicit `test`/`build` scripts.
4. **Lockfile discipline.** `--frozen-lockfile` fails if `bun.lock` and
   `package.json` disagree. Add or upgrade dependencies in the main
   checkout first — as one coordinated change: update the constraint in
   `package.json` (exact pins count too: e.g. `"nx": "24.0.2"` must be
   edited when that exact version is unavailable — an unchanged
   constraint can never satisfy a different lockfile version), regenerate
   `bun.lock`, and commit both files together; then re-create or
   re-install in the worktree with `--frozen-lockfile`. Never widen
   `package.json` ranges ad hoc and never hand-edit the lockfile.
