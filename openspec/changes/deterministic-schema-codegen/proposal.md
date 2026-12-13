# Why

`adt-schemas` generated output is stale relative to its canonical generator and
inputs. In particular, generated `blueSource` types omit `atom:link` entries
that runtime parsing exposes, while the canonical codegen command invokes
Prettier even though the root ignore file makes that invocation a no-op for
generated schema trees. Several hand-maintained custom XSD inputs are also not
well-formed XML, but lenient parsing and swallowed dependency-discovery errors
allow invalid input to silently alter generated output.

This change is a correctness and tooling-truthfulness slice. It does not expand
schema features, implement transaction consistency, or make live-SAP claims.

## What Changes

- Make XSD parsing fail loudly for malformed XML instead of accepting a partial
  DOM. Dependency discovery must not swallow parse failures that can silently
  drop generated relationships.
- Correct malformed hand-maintained custom XSD inputs at the source.
- Resolve the formatter contradiction with a narrow generated-tree architecture:
  `adt-schemas` generated output is formatter-controlled, while unrelated
  plugin generated trees remain ignored by the broad repository formatting gate.
- Regenerate `adt-schemas` output through the canonical Nx target and document
  intentional semantic diffs, including legitimate `atom:link`/`etag` expansion.
- Add regression coverage for malformed input, unresolved references, transitive
  imports, generated `blueSource` link typing, and byte-idempotent regeneration.
- Add the smallest CI-suitable freshness/idempotency boundary that works from
  committed/custom inputs and documents the remaining external SAP download
  reproducibility risk rather than hiding it.

## Capabilities

### New Capabilities

- `ts-xsd-codegen`: deterministic, fail-closed schema code generation and
  freshness boundaries for generated schema trees.

## Impact

- `packages/ts-xsd` — strict parsing/discovery behavior and regression tests.
- `packages/adt-schemas` — corrected custom XSD inputs, canonical generated
  output, formatting/check targets, and regression tests.
- `tools/p2-cli` / `packages/adt-schemas/scripts` — cheap deterministic ordering
  or fail-loud collision handling if required by extraction evidence.
- `.prettierignore` and Nx project configuration — narrow formatter ownership.
- No live SAP validation is claimed.
