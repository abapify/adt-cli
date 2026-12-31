# @abapify/nx-npm-trust

Internal Nx plugin that registers a single `npm-trust-check` target on
every publishable workspace package. The target drives the
full **npm publishing lifecycle** from a single entry point — read-only
checks by default, safe remediations with `--fix`, and OIDC trusted
publishing bootstrap with `--prepare`.

## Usage

```bash
# Read-only — CI gate before `nx release publish`:
bunx nx run-many -t npm-trust-check

# Patch publishConfig, fix npm access status + MFA (requires npm login):
bunx nx run-many -t npm-trust-check --fix
bunx nx run adt-cli:npm-trust-check --fix --mfa=none

# Bootstrap trusted publishing (0.0.0 placeholder + `npm trust github`):
bunx nx run-many -t npm-trust-check --prepare

# Full lap on a single package:
bunx nx run adt-cli:npm-trust-check --fix --prepare
```

One target, opt-in behaviour via flags. `forwardAllArgs: true` on the
underlying executor means any flag that Nx does not recognise is passed
straight to the script — no `--args="..."` wrapping required.

| flag                 | effect                                                                                     | needs npm auth? |
| -------------------- | ------------------------------------------------------------------------------------------ | --------------- |
| _(none)_             | Read-only probe (`npm view`, `npm access get`, `npm trust list`).                          | no              |
| `--fix`              | Also patches `publishConfig.access=public` in `package.json` and runs `npm access set`.    | yes             |
| `--mfa=<target>`     | With `--fix`: runs `npm access set mfa=<target> <pkg>` (e.g. `none` for OIDC).             | yes             |
| `--prepare`          | Publishes a `0.0.0` placeholder for brand-new packages + `npm trust github …`.             | yes + 2FA       |
| `--require-existing` | CI gate: fails when the package is not on npm yet — OIDC cannot bootstrap a new package.   | no              |
| `--pack-check`       | CI gate: `npm pack --dry-run` must contain `dist/` files (empty-tarball guard).            | no              |
| `--verbose`          | Print the structured JSON report after the human summary, including probe diagnostics.     | no              |
| `--trust-workflow=…` | GitHub Actions workflow filename (default `publish.yml`).                                  | —               |
| `--trust-repo=…`     | `<owner>/<repo>` allowed to publish via OIDC. Auto-detected from `git remote`.             | —               |
| `--trust-provider=…` | `github` (default) or `gitlab`. GitLab also needs `--trust-namespace` + `--trust-project`. | —               |

## Publish gate (CI)

`.github/workflows/publish.yml` does **not** run a bare
`nx run-many -t npm-trust-check` before publishing — one failing package
would abort the run and block every release (that is how the public
registry stalled at 0.4.94 while the repo kept releasing). Instead it runs
the gate:

```bash
bun tools/nx-npm-trust/src/gate.ts          # mutating (CI)
bun tools/nx-npm-trust/src/gate.ts --dry-run # report only, local
```

The gate runs the same `--require-existing --pack-check` preflight per
package, then:

- **Ready packages** — published as usual.
- **Sole `not on npm` packages** — a package that is _confirmed absent_
  from the registry (`checks.exists === false`) and whose only problem is
  that absence is marked `"private": true` with an explicit
  `nx-release-publish` target. `@nx/js:release-publish` skips private
  packages with a warning and exits successfully, so the publish job stays
  green while everything that CAN publish DOES publish. The marker is
  ephemeral (runner workspace only, never committed) and self-healing:
  once `nx run <pkg>:prepare-for-publish` has bootstrapped the package on
  npm, the gate leaves it untouched.
- **Internal dependents** of such a package are skipped too — through the
  dependency edges whose absence can break a consumer's install:
  `dependencies` and non-optional `peerDependencies` (npm ≥ 7
  auto-installs unsatisfied peers). `devDependencies` and
  `optionalDependencies` are excluded: npm packs devDependencies into the
  published manifest, but consumers never INSTALL a dependency's
  transitive devDependencies, and npm tolerates unresolvable
  optionalDependencies (and optional peers declared via
  `peerDependenciesMeta`) with a warning — so edges through those
  sections must not withhold a package. Dependents would otherwise pin a
  dependency version that never reaches the registry and ship a broken
  install tree. The cascade walks the full dependents graph transitively
  (cycle-safe, deduplicated), and every skipped package lands in the
  `--skip-list-file` output the publish workflow's smoke test consumes.
  Registry/CDN lag is out of scope: a dependency that is already on npm
  but whose new version has not propagated yet is invisible to this
  preflight — that case is caught by the publish workflow's post-publish
  propagation retry, not by this cascade.
- **Everything else BLOCKS the release** (exit 1): pack-check failures,
  manifest-hygiene problems, registry timeouts, crashed checks, or
  `not on npm` combined with any other problem. With 40+ packages, "at
  least one ready" must never greenlight a broken existing package. A
  failing gate mutates nothing.
- **Exit code** — `0` when at least one package is ready and nothing is
  blocking; `1` when any package has a blocking problem or none is ready
  (systemic registry/build failure; abort before publishing nothing).

Unit tests: `bunx nx run nx-npm-trust:test`.

## What is actually checked

For each non-private publishable workspace:

1. `package.json` hygiene — `name`, `version`, `publishConfig.access=public`,
   `files` allowlist.
2. `npm view <name>` — exists on npm? first publish? network unreachable?
3. `npm access get status <name>` — current public/private visibility.
4. `npm access list collaborators <name>` — who can publish via classic
   tokens.
5. `npm trust list <name>` — currently registered trusted publishers
   (GitHub Actions / GitLab / CircleCI OIDC) — requires npm ≥ 11.5.1 and
   registry authentication. Probe failures are reported as unavailable
   diagnostics, not as proof that no trusted publisher is configured. These
   diagnostics stay out of the one-line summary because they are non-blocking;
   rerun with `--verbose` to inspect `checks.trustedPublishers` in the
   structured JSON report.

Exits non-zero when required metadata is missing or
`publishConfig.access` is wrong. **First publish** (package not yet on
npm) is NOT an error — it is reported as `not on npm` in the summary —
unless `--require-existing` is passed, in which case a missing package is
an error.

## What `--fix` does

On top of the checks:

1. **Local `package.json` patch** — sets `publishConfig.access = "public"`
   in place when missing or wrong. Offline, idempotent.
2. **`npm access set status=public <pkg>`** — only for packages already on
   npm whose remote visibility drifted to `private`.
3. **`npm access set mfa=<target> <pkg>`** — only when `--mfa=<target>` is
   explicitly passed (e.g. `--mfa=none` before moving a package to OIDC
   trusted publishing).

## What `--prepare` does

For each non-private publishable workspace:

1. If the package does not exist on npm yet, publishes a **`0.0.0`
   placeholder** from a temp directory. **This is not your real code** —
   only a registry stub so that `npm trust` has something to attach to.
   The real release happens later via the normal `nx release publish`
   path in CI.
2. Runs `npm trust github <pkg> --file <workflow> --repo <owner/repo>
--yes` to register the GitHub Actions OIDC trusted publisher. If the
   trust entry already exists the output contains `already` and the
   target treats it as a successful no-op.

After `npm-trust-check --prepare` is green for every package, CI can
publish via OIDC without any long-lived `NPM_TOKEN` secret.

Requirements:

- npm CLI ≥ 11.10.0 (`npm install -g npm@^11.10.0`)
- Node.js ≥ 22.14.0
- 2FA on the npm account
- `npm login` completed in the current shell

## Why not just `npm publish --dry-run`?

`--dry-run` still requires auth and a clean working tree, and it hides
the most common blockers for a scoped public package published via OIDC:

- Repo-level `@scope:registry=` pinned to GitHub Packages (common
  `.npmrc` pattern in this monorepo) redirects `npm` metadata requests
  away from npmjs.org and makes authless probes fail with 401.

This plugin always probes the public npm registry via `--registry` +
`--<scope>:registry=` overrides, so the `.npmrc` scope pin does not
interfere.

## How it's wired

Registered in the root `nx.json` under `plugins`:

```json
{
  "plugin": "./tools/nx-npm-trust/src/index.ts"
}
```

The plugin's `createNodesV2` matches `**/package.json`, reads
each manifest, skips packages with `"private": true`, and attaches a
single `npm-trust-check` target that invokes the compiled `check.js`
script via the configured runtime.

Options (all optional, set via `nx.json` plugin options):

| option             | default                         | purpose                                              |
| ------------------ | ------------------------------- | ---------------------------------------------------- |
| `targetName`       | `"npm-trust-check"`             | Name of the target.                                  |
| `runtime`          | `"bun"`                         | Runtime used to execute the checker script.          |
| `registry`         | `"https://registry.npmjs.org/"` | Registry probed and published to.                    |
| `trustWorkflow`    | `"publish.yml"`                 | GitHub Actions workflow allowed to publish via OIDC. |
| `trustRepo`        | auto (git remote)               | `<owner>/<repo>` allowed to publish.                 |
| `publishablePaths` | `["packages/"]`                 | Project-root prefixes treated as publishable.        |

## Credits

The `--prepare` logic is ported from @pplenkov's `npm-publish` skill
(`scripts/prepare-ci.mjs`) — same workflow (detect provider → find
publishable packages → publish `0.0.0` placeholders → `npm trust …`),
reshaped as a per-package Nx target so it plays well with
`nx run-many` / `nx affected`.
