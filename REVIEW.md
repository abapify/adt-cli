# Review Policy

These rules must always be observed when reviewing or contributing to `abapify/adt-cli`. They are the source of truth for what makes a PR merge-ready.

## Non-negotiable quality gates

- `bunx nx build` succeeds for the affected packages and for the full workspace when touched.
- `bunx nx test` passes for the affected packages; new behavior is covered by a unit/integration test or the PR explains why it cannot be tested without an SAP system.
- `bunx nx typecheck` produces no TypeScript errors.
- `bunx nx lint` produces no errors and auto-fixes are applied.
- `bunx nx format:write` is run before every commit; `bunx nx format:check` passes before push.
- No secrets, credentials, tokens, or `.env` files are committed.
- **No real-world SAP identifiers** — system sids, transport numbers, task
  numbers, hostnames, or client numbers — anywhere in the diff (tests,
  fixtures, scripts, docs, commit messages). Test and script files must use
  only neutral placeholders (`DEV`/`DEVK`-prefixed ids like `DEVK958193`,
  synthetic clients `100`/`200`, example hostnames like `dev.example.com`, per
  [`.agents/rules/development/public-identifiers.md`](.agents/rules/development/public-identifiers.md)).
  This is a hard review blocker: reject the PR and require replacement with
  `DEVK` placeholders before re-review — do not approve with a follow-up TODO.
- No `any` type or reflection-based lazy attribute access without a documented reason and a TODO linking to a cleanup issue.

## Dependencies and CI

- Keep `bun.lock` tracked and prevent private registry URLs through repository registry configuration or CI validation. The workspace uses Bun workspaces and `workspace:*` protocol.
- `package.json` workspace declarations, `nx.json`, and `bun.lock` must remain consistent.
- GitHub Actions workflow versions must be pinned to real, current release tags.
- OIDC trusted publishing is used for npm releases; no `NPM_TOKEN` secret is committed.

## Agent-facing artifacts

- The root `AGENTS.md` and `.agents/repo-guide.md` are updated when build/test conventions or repository layout change.
- The root `REVIEW.md` (this file) is updated when the review policy changes.
- `.agents/rules/` are the single source of truth for agent behavior. `.cursor/` is a thin native wrapper with Cursor-specific `.mdc` rules and command frontmatter that point to `.agents/`. `.windsurf/` is a deprecated redirect-stub layer.
- `website/docs/` is a 1-to-1 projection of code where possible. Run `bun .agents/skills/docs-sync/scripts/check-structure.ts` before declaring docs work complete; run `bun .agents/skills/docs-sync/scripts/generate-stubs.ts --write` to materialise missing stubs.

## Code and design

### Schema → Contract → Client flow

The type pipeline is intentional and must not be short-circuited:

```text
SAP XSD files
  → ts-xsd (parse + type inference)
  → adt-schemas (schema literals as TypeScript exports)
  → adt-contracts (specific endpoint descriptors wrapping schemas)
  → adt-client (executes contracts, full type inference at call site)
```

- Fix XSD or the generator; do not hand-edit schema literals in `packages/*/src/schemas/generated/**` or `packages/adt-schemas/.xsd/sap/**`.
- Contracts in `adt-contracts` must reference schemas exported from `adt-schemas`.
- `adt-client` consumes contracts; it does not re-declare endpoint shapes.

### MCP ↔ CLI parity

- Every CLI subcommand must have a matching fine-grained MCP tool, and every fine-grained CLI-backed MCP tool must have matching behavior, flags, output shape, and error messages. HTTP-transport lifecycle tools (`sap_connect` / `sap_disconnect`, or their facade aliases) remain transport-specific exceptions.
- Canonical aggregation or multiplexing surfaces (the facade tools and the explicit hyperfocused `sap` surface) are additional aliases over existing fine-grained/shared-service behavior, not new command capabilities. They do not require CLI aliases when they only reuse existing implementations and document that boundary.
- New shared CLI-backed behavior adds the CLI command **and** the fine-grained MCP tool in the same change, plus a parity test in `packages/adt-cli/tests/e2e/parity.*.test.ts`. Pure MCP transport or surface-composition changes must instead document the explicit no-CLI boundary and prove exact reuse of the underlying implementation.
- MCP tool handlers delegate to shared service functions exported from `adt-services` or lower-level packages; `adt-cli` may re-export them for compatibility but must not become a runtime dependency of `adt-mcp`.
- `adt-cli` must never depend on `adt-mcp` (forbidden cycle). `adt-mcp` must not depend on `adt-cli` at runtime.

### Generated and downloaded artifacts

| Pattern                               | Lifecycle           | Rule                                                   |
| ------------------------------------- | ------------------- | ------------------------------------------------------ |
| `packages/*/src/schemas/generated/**` | Codegen output      | Never edit — fix the generator or XSD source           |
| `packages/adt-schemas/.xsd/sap/**`    | Downloaded from SAP | Never edit — create custom extension in `.xsd/custom/` |
| `packages/adt-schemas/.xsd/custom/**` | Hand-maintained     | Safe to edit                                           |
| `packages/*/dist/**`                  | Build output        | Never edit                                             |

If an edit keeps "reverting", something is regenerating the file. Stop and check Nx targets before force-writing.

## Merge readiness

A PR is merge-ready only when:

1. The scope and implementation match the PR title and description.
2. All local quality gates pass (`build`, `test`, `typecheck`, `lint`, `format:check`).
3. All required CI checks are green on the current HEAD.
4. All SAST/security annotations are triaged (fixed, suppressed with reason, or out-of-scope with a linked issue).
5. All review threads are resolved with either a code change or a documented decision in the thread.
6. This `REVIEW.md` is respected; if the PR changes the policy, `REVIEW.md` itself is updated in the same PR.
