# Tasks

## Implementation

- [x] Enforce presence-based `corrnr`/`devc` mutual exclusion in shared MCP `executeGctsCommit` before `resolveClient`.
- [x] Enforce the same invalid-conflicting-input contract in `adt gcts commit` before `getGctsClient(ctx)` with CLI-facing flag wording.
- [x] Reject explicitly empty single selectors in both surfaces before client resolution/creation without tightening whitespace-only or other non-empty compatibility behavior.
- [x] Preserve exact valid-input corrnr-only, devc-only, rid-fallback, message/default-message, description, and `autoPush` behavior.
- [x] Keep strict `sap_admin` validation, write-safety policy/evidence semantics, endpoint behavior, authentication, destination/scoped execution, session lifecycle, and request-body shape unchanged.
- [x] Document why no new cross-package shared helper is introduced for this small invariant.

## Verification

- [x] Add direct shared-operation regression coverage proving conflicting and explicitly empty input is rejected before client resolution with zero client resolutions and no commit call.
- [x] Add direct valid-input shared-operation coverage for corrnr-only, devc-only, and rid-fallback request bodies/default messages.
- [x] Add CLI unit regression coverage proving conflicting and explicitly empty input is rejected before client creation and no commit contract call occurs.
- [x] Add CLI unit valid-input coverage for corrnr-only, devc-only, and rid-fallback request bodies/default messages.
- [x] Add mock-backed CLI/fine-grained-MCP parity coverage for conflicting and explicitly empty input rejection without weakening existing valid-input parity.
- [x] Preserve write-safety defense-in-depth evaluation tests and document their independent boundary.
- [x] Update hand-written MCP and CLI user documentation truthfully; leave generated schema tables to their owning generators.
- [x] Run focused MCP, CLI plugin, and parity tests.
- [x] Run impacted Nx test/typecheck/lint/build gates serially without cache.
- [x] Validate this OpenSpec change with `bunx openspec validate align-gcts-commit-target-validation --strict`.
- [x] Run docs freshness checks as applicable, website build, formatting, and `git diff --check`.
