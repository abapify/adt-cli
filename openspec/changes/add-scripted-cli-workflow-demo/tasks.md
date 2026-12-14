# Tasks

## 1. Specification and fixture seam

- [x] 1.1 Create strict-validating OpenSpec artifacts for the scripted demo contract.
- [x] 1.2 Add the narrowest fixture/search/source support needed for a deterministic program checkout demo.

## 2. Demo runner and verification

- [x] 2.1 Implement a local demo runner that starts the fixture mock server on an ephemeral port.
- [x] 2.2 Execute real CLI commands for auth, search, source read, checkout, and diff with isolated HOME/workspace state.
- [x] 2.3 Normalize ephemeral ports and temporary paths in captured evidence.
- [x] 2.4 Implement `--check` mode for drift detection without live SAP credentials.
- [x] 2.5 Verify normalization and transcript comparison through an actual `--check` run.

## 3. User-facing artifact

- [x] 3.1 Curate a normalized transcript artifact intended for check-in clearly labeled as mock/fixture evidence.
- [x] 3.2 Add a website documentation page or section explaining exact reproduction steps and limitations.
- [x] 3.3 Link the artifact from website navigation/discovery paths.

## 4. Validation

- [x] 4.1 Run strict OpenSpec validation.
- [x] 4.2 Run affected build, typecheck, lint, and test targets.
- [x] 4.3 Run website documentation validation/build when docs change.
- [x] 4.4 Run formatting and `git diff --check` before handoff.
