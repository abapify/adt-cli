---
title: Release maturity and supply-chain evidence
description: Evidence-linked release stability, compatibility, npm publishing, dependency-review, container-attestation, and container vulnerability-scanning boundaries for abapify/adt-cli.
---

# Release maturity and supply-chain evidence

This page documents the current release and supply-chain posture of the
abapify/adt-cli repository. It links claims to workflow and configuration
evidence where practical. It is not a stability certification, a security
audit, or a promise of enterprise upgrade support.

:::warning Current npm publish status
Audit snapshot: 2026-12-09. Release/tag automation and npm publication are
separate evidence. Recent `release.yml` runs are green and repository release
tags continue to advance, but `publish.yml` is currently failing repeatedly.
Audited failing
[run 48409869968](https://github.com/abapify/adt-cli/actions/runs/48409869968)
shows the trusted-publishing preflight stopping before publication because
`@abapify/adt-plugin-gcts-blob@0.4.158` is not present on npm and OIDC trusted
publishing cannot create the initial package. At that audit point, npm `latest`
for [`@abapify/adt-cli`](https://www.npmjs.com/package/@abapify/adt-cli),
[`@abapify/adt-mcp`](https://www.npmjs.com/package/@abapify/adt-mcp), and
[`@abapify/adt`](https://www.npmjs.com/package/@abapify/adt) was `0.4.94`
while repository package manifests and tags were `0.4.158`. Treat repository
tags as fixed source-release evidence, not proof that the same version is
installable from npm. Check the current
[publish workflow history](https://github.com/abapify/adt-cli/actions/workflows/publish.yml)
and npm package pages before relying on any package version.
:::

## Stability boundary

abapify is currently a **pre-1.0, 0.x fixed-release-group project**:

- The Nx release configuration applies one release versioner to
  `packages/*`, uses conventional commits, creates project and workspace
  changelogs, tags `v{version}`, and creates GitHub releases. The release
  workflow describes the versioning mode as fixed: package manifests in the
  release group advance together to the same release version.
- There is **no semver-stable public API, CLI command-line, MCP tool-schema,
  REST contract, or output-format compatibility guarantee** before 1.0.
  Breaking changes can occur in any 0.x release; the pre-1.0 line does not
  provide a patch/minor compatibility guarantee.
- Pin exact package versions in dependent projects and CI. Do not use a
  floating `^0.x` range if an unnoticed behavioral change is unacceptable.
  Validate the exact pinned version in your own landscape before upgrading.
- The evidence to inspect before accepting an upgrade is the release tag,
  workspace changelog, per-package changelog, GitHub release notes, and diff
  for that exact version. Migration notes are evidence only when they are
  present in those artifacts; this page does not invent a migration-guide or
  deprecation-window commitment.

Evidence:

- [Nx release configuration](https://github.com/abapify/adt-cli/blob/main/nx.json)
- [workspace changelog](https://github.com/abapify/adt-cli/blob/main/CHANGELOG.md)
- [`@abapify/adt-cli` changelog](https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/CHANGELOG.md)
- [`@abapify/adt-cli` package manifest](https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/package.json)
- [GitHub releases](https://github.com/abapify/adt-cli/releases)

## Deprecation and compatibility reality

No 1.0 release, long-term-support line, backport line, or fixed deprecation
window is currently committed to. A deprecated or replacement surface can
still change or be removed while the project is pre-1.0. Treat changelog and
GitHub release entries — including migration notes when present — as required
review input for every upgrade rather than assuming forward or backward
compatibility.

The generated [compatibility evidence matrix](/compatibility) is object- and
surface-support evidence, not a release-compatibility guarantee. The
[security posture](/security) is similarly a current-state boundary document,
not a certification.

## Release automation evidence

The repository already has release automation in
[`.github/workflows/release.yml`](https://github.com/abapify/adt-cli/blob/main/.github/workflows/release.yml):

- pushes to `main` and manual dispatch both run the same release job;
- the automatic path lets `nx release` infer a version specifier from
  conventional commits since the last release tag, while manual dispatch can
  select a specifier, dry-run mode, first-release mode, affected-only
  publishing, npm publishing, GitHub Packages publishing, or Docker image
  publishing;
- `nx release` performs versioning, changelog generation, tagging, and the
  release commit/push flow, with workspace GitHub releases enabled by the Nx
  release configuration;
- release tags use the `v{version}` pattern;
- because tag pushes made by `GITHUB_TOKEN` do not cascade-trigger other
  workflows, the release workflow explicitly dispatches `publish.yml` with
  the release tag so the publish job checks out the intended release commit;
- optional reusable jobs can publish to GitHub Packages and build/push the
  container images when explicitly selected.

This automation evidence does **not** itself prove semantic compatibility or
npm availability. It proves how repository versions, changelogs, tags, GitHub
releases, and publish dispatch are currently produced. A green release run is
not evidence that the dispatched publish run succeeded.

## npm publishing workflow evidence and current blocker

The repository has npm publishing automation in
[`.github/workflows/publish.yml`](https://github.com/abapify/adt-cli/blob/main/.github/workflows/publish.yml):

- the job requests `id-token: write` and keeps `contents: read` for npm
  OpenID Connect trusted publishing;
- the job removes repository and `setup-node` npm token configuration that
  would interfere with npm's OIDC trusted-publishing flow, then diagnoses
  whether the expected GitHub OIDC environment is present;
- all packages are built before publishing so publish artifacts exist;
- a preflight `npm-trust-check` target checks package existence, package
  publish configuration/access metadata, and packed contents; with
  `--require-existing` it fails packages absent from npm, and with
  `--pack-check` it requires `npm pack --dry-run` evidence for distributable
  files. Its trusted-publisher probe is diagnostic, not proof that every
  package has a currently valid trusted-publisher registration;
- the publish step sets `NPM_CONFIG_PROVENANCE: true` and
  `NPM_CONFIG_ACCESS: public`, so the workflow requests npm provenance
  attestations for packages it publishes;
- affected-package logic compares the release commit against the previous
  release tag, restores unaffected package manifests only when the previous
  version is actually present on npm, adjusts internal dependency pins, and
  then runs `nx release publish`;
- when the publish step is reached, a post-publish smoke test is defined to
  install the published `@abapify/adt-cli`, `@abapify/adt-mcp`, and
  `@abapify/adt` packages in an isolated temporary project, run the CLI,
  import the MCP package, and execute the bundled `adt` artifact.

The current blocker is the preflight existence check working as designed:
`@abapify/adt-plugin-gcts-blob` is a new publishable package that does not
exist on npm, and OIDC trusted publishing cannot create that first package.
A maintainer must bootstrap it from a repository checkout with
`bunx nx run adt-plugin-gcts-blob:prepare-for-publish` after completing npm
login. The
[bootstrap implementation](https://github.com/abapify/adt-cli/blob/main/tools/nx-npm-trust/src/check.ts)
publishes an empty `0.0.0` placeholder if needed and registers the GitHub
trusted publisher for `publish.yml`; it requires npm login plus 2FA. Until
that bootstrap happens and a later publish run is green, repository
release tags can continue to advance without corresponding npm package
versions becoming installable.

This is workflow-configuration and execution-path evidence. It is **not** a
claim that the publish pipeline is currently green, that provenance has been
independently verified for every historical package version, or that every
past publish succeeded under the current configuration.

## Pull-request dependency review

This slice adds
[`.github/workflows/dependency-review.yml`](https://github.com/abapify/adt-cli/blob/main/.github/workflows/dependency-review.yml),
a separate pull-request workflow using `actions/checkout` and
`actions/dependency-review-action` pinned to immutable commits for upstream
`v7.0.1` and `v5.0.1` respectively. The workflow is configured with
`vulnerability-check: true`, `license-check: false`, and
`fail-on-severity: high`, so introduced dependency vulnerabilities at high
or critical severity fail the pull-request check. It grants only
`contents: read` and does not enable pull-request comment writes.

This control reviews dependency changes in pull requests through GitHub's
dependency-graph/dependency-review data. GitHub's
[supported dependency-graph ecosystems](https://docs.github.com/en/code-security/reference/supply-chain-security/dependency-graph-supported-package-ecosystems)
list npm `package.json` support and recommend `package-lock.json` for locked
npm dependency evidence; they do not list Bun or `bun.lock` as a statically
supported lockfile ecosystem. Because this repository uses Bun, the workflow
is useful for dependency changes visible to GitHub — including supported
`package.json` metadata and GitHub Actions workflow dependencies — but it is
**not** evidence of full Bun transitive-lockfile coverage. No dependency
submission implementation exists in this slice.

This is also not a full repository vulnerability scan, a remediation
commitment, or evidence that existing dependencies are free of
vulnerabilities.

## Docker image SBOM and provenance attestations

The container lane in
[`.github/workflows/docker.yml`](https://github.com/abapify/adt-cli/blob/main/.github/workflows/docker.yml)
is a bounded three-image matrix:

| Image lane   | Dockerfile              | GHCR repository              |
| ------------ | ----------------------- | ---------------------------- |
| `adt-cli`    | `Dockerfile`            | `ghcr.io/abapify/adt-cli`    |
| `adt-mcp`    | `Dockerfile.mcp`        | `ghcr.io/abapify/adt-mcp`    |
| `adt-server` | `Dockerfile.adt-server` | `ghcr.io/abapify/adt-server` |

Each matrix lane passes its Dockerfile through the `docker/build-push-action`
`file` input and sets the upstream build-push inputs:

- `sbom: true`
- `provenance: mode=max`

The lanes preserve the intended semver, commit-SHA, and conditional `latest`
tag metadata behavior. `docker/metadata-action` is configured with
`context: git` so a release-called run derives tags from the checked-out
release tag rather than the caller workflow's `main` ref; this corrects the
reusable-workflow tagging configuration, but a real release-called run is
still required as execution evidence. The lanes use per-image GitHub Actions
build-cache scopes so the three distinct images do not share one cache scope.
The GitHub and Docker actions used by the workflow are pinned to immutable
commits with version comments. When that workflow builds and pushes an image
to GHCR, Buildx generates SBOM and build-provenance attestations for that
image as part of the build/push evidence. The workflow can be run manually or
called from the release workflow when its Docker publishing input is selected.

These attestations are evidence generation, not vulnerability scanning. The
attestation configuration does **not** add or claim image signing, admission
control, or runtime enforcement. The workflow definition alone is also not
execution evidence or anonymous-pull evidence: it does not prove that the new
`adt-mcp` or `adt-server` GHCR packages have been published, made visible, or
made anonymously available. Package visibility and anonymous availability
must be verified after the first real publish. Container vulnerability
scanning is documented in the next section.

## Container image vulnerability scanning evidence

The repository defines a post-push Trivy scan lane for each of the three
container matrix entries in
[`.github/workflows/docker.yml`](https://github.com/abapify/adt-cli/blob/main/.github/workflows/docker.yml)
after that entry's build/push step:

- `ghcr.io/abapify/adt-cli` is scanned under the `container-image-cli`
  code-scanning category;
- `ghcr.io/abapify/adt-mcp` is scanned under the `container-image-mcp`
  code-scanning category;
- `ghcr.io/abapify/adt-server` is scanned under the `container-image-server`
  code-scanning category.

For every image lane:

- the scan target is `<matrix-repository>@<build-digest>` — for example
  `ghcr.io/abapify/adt-mcp@sha256:<digest>` — captured from that lane's
  `docker/build-push-action` digest output, not a mutable tag, so the evidence
  is unambiguous about which artifact was scanned;
- the image name and exact scan target are written to `GITHUB_STEP_SUMMARY`,
  making the scanned digest observable in the workflow run summary;
- the scan uses
  [`aquasecurity/trivy-action`](https://github.com/aquasecurity/trivy-action)
  pinned to an immutable commit for upstream `v0.36.0`, with
  `severity: HIGH,CRITICAL`, `scanners: vuln`, `vuln-type: os,library`,
  `ignore-unfixed: true` (fixed-only semantics — vulnerabilities without an
  available fix do not fail the gate), `exit-code: '1'`, and a bounded
  `10m0s` timeout;
- results are emitted in SARIF and uploaded to GitHub code scanning with
  `github/codeql-action/upload-sarif` pinned to an immutable commit for
  upstream `v4.39.6`, under the lane-specific category listed above, so
  findings are visible in the repository's code-scanning alerts. The upload
  still runs when the Trivy step fails on detected vulnerabilities but is
  skipped when no SARIF file was produced;
- because a called workflow's permissions can never exceed the caller job's
  permissions, the reusable-workflow caller in
  [`.github/workflows/release.yml`](https://github.com/abapify/adt-cli/blob/main/.github/workflows/release.yml)
  grants `actions: read` (needed by `upload-sarif` to resolve the workflow
  analysis key) and `security-events: write` alongside the existing
  `contents: read` and `packages: write`.

This is a **post-publish detection lane, not pre-publish prevention**: each
scan runs after that lane's image has already been pushed to GHCR. A failing
scan fails the workflow lane and records code-scanning evidence, but it does
**not** remove, quarantine, or otherwise mutate the already-pushed image. The
workflow definition alone is not scan execution evidence or anonymous-pull
evidence: it does not prove that any particular published image has been
scanned, is vulnerability-free, or is anonymously available. Confirm current
execution in the
[Docker workflow history](https://github.com/abapify/adt-cli/actions/workflows/docker.yml)
and
[code-scanning alerts](https://github.com/abapify/adt-cli/security/code-scanning)
before relying on scan results. New GHCR package visibility and anonymous
availability must be verified after the first real publish. The severity gate
is intentionally limited to HIGH/CRITICAL fixed vulnerabilities; it is not a
full image scan and not a remediation commitment.

## Explicit non-claims

The current repository evidence does not establish any of the following:

- a 1.0 release or stable public API/CLI compatibility promise;
- an LTS, maintenance, or backport release line;
- a fixed deprecation window or guaranteed migration path;
- an independent security audit, certification, or SLSA-level claim;
- enterprise upgrade validation, production operations validation, or a
  hosted-service commitment;
- live SAP or SAP BTP validation of the documented behavior;
- container image signing, admission control, or runtime enforcement;
- evidence that any published GHCR image is vulnerability-free, that the new
  `adt-mcp` or `adt-server` GHCR packages are anonymously pullable, or that the
  three-image matrix lane has executed; workflow definition alone is not
  execution or anonymous-pull evidence for a particular pushed image;
- prevention of publishing a vulnerable image — the Trivy lane runs
  post-push and does not remove or quarantine an already-pushed image;
- verification of npm provenance for every historical published package;
- evidence that the current npm publish pipeline is green or that the latest
  repository release tag is installable from npm;
- full Bun `bun.lock` transitive dependency-review coverage in the absence of
  dependency submission evidence.

## Practical upgrade review checklist

Before upgrading an exact pinned version:

1. Read the target GitHub release notes, workspace changelog, package
   changelog, and migration notes if present.
2. Compare the exact tags you are moving from and to; do not rely on the
   major/minor/patch label alone while the project is pre-1.0.
3. Re-read the target tag's `website/docs/security.md`,
   `website/docs/compatibility.md`, and
   `website/static/compatibility-matrix.json` when those files exist in that
   tag. The current unversioned [security posture](/security) and
   [compatibility evidence matrix](/compatibility) are latest-site evidence,
   not evidence for an older target tag; if the target tag does not contain
   versioned evidence, treat that evidence as absent rather than substituting
   current documentation.
4. Inspect the target workflow files if release provenance, dependency
   review, or container attestations are part of your acceptance criteria.
5. Validate the exact version in a disposable SAP landscape before using it
   for write or operational actions.
