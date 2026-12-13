# Tasks

## 1. Investigation and specification

- [x] 1.1 Independently reproduce checked-in/generated drift and classify formatting-only versus semantic differences.
- [x] 1.2 Verify whether repeated canonical generation is byte-identical before changes and isolate nondeterminism if present.
- [x] 1.3 Verify malformed custom XSD inputs, lenient parser behavior, dependency-error swallowing, and missing-reference policy.
- [x] 1.4 Verify extraction/flattening collision behavior and the current target-closure impact boundary.

## 2. Correct inputs and generator failure semantics

- [x] 2.1 Correct malformed hand-maintained custom XSD inputs at source.
- [x] 2.2 Make `parseXsd` fail loudly for malformed XML and propagate dependency parse failures through the codegen runner.
- [x] 2.3 Implement cheap deterministic sorting or fail-loud collision handling for extraction/flattening where current inputs can affect output.
- [x] 2.4 Resolve the formatter contradiction with a narrow, documented formatter architecture.

## 3. Regression coverage and freshness boundary

- [x] 3.1 Add `ts-xsd` tests proving malformed XSD fails, dependency parse errors fail, transitive references are preserved, invalid required references fail loudly where designed, and dry-run mode does not delete outputs.
- [x] 3.2 Add `adt-schemas` regression coverage proving generated flattened `blueSource` types expose `link` including optional `etag` consistently with runtime parsing.
- [x] 3.3 Add the smallest robust generated-output freshness or idempotency gate and document its external SAP input boundary.
- [x] 3.4 Prove the fresh-checkout download toolchain resolves the explicitly built `p2-cli` entrypoint without relying on a post-install workspace bin link.
- [x] 3.5 Prove the staged freshness check resolves the workspace `ts-xsd` config imports and built CLI in a fresh isolated install.
- [x] 3.6 Add regression coverage for warning-level malformed XML, included type declarations in direct generation APIs, and inherited simple-content scalar/attribute semantics.
- [x] 3.7 Add regression coverage for restriction-derived simple content, declaring-schema scalar context, cyclic schema imports, illegal XML characters, include dependency context, and inline-root name collisions.

## 4. Regeneration and validation

- [x] 4.1 Regenerate `adt-schemas` output only through the canonical Nx target and explain intentional semantic diffs.
- [x] 4.2 Run canonical generation twice and prove byte idempotency or stop with exact diff evidence.
- [x] 4.3 Run strict OpenSpec validation, relevant tests/typecheck/lint/build, `format:write`, `format:check`, `git diff --check`, and local CodeScene delta if available.
