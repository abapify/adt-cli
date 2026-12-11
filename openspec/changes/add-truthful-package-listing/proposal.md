## Why

`AdkPackage.getObjects()`, `getSubpackages()`, and `getAllObjects()` use a
bounded quickSearch probe but return bare arrays. CLI package commands then
render those array lengths as if they were exact package totals. Because
quickSearch does not expose total-count evidence and post-filtering can consume
probe rows, those counts are only returned-row counts.

PR #544 introduced `listPackageObjectsBounded` with explicit tri-state
completeness evidence for the MCP-facing service layer. This change carries
that contract into ADK and the CLI without breaking the existing bare-array
methods or changing their filtering semantics.

## What Changes

- Add metadata-preserving `AdkPackage` listing methods for direct objects,
  direct subpackages, recursive subpackages, and recursive objects while
  preserving the existing bare-array methods as compatibility wrappers.
- Move the bounded package-object listing implementation into ADK as the shared
  implementation and re-export it from `adt-services`, preserving the existing
  public service function name and additively extending the metadata contract
  with the explicit missing-`packageName` policy evidence.
- Add an explicit missing-`packageName` filter policy to the shared bounded
  listing contract. The default remains the MCP-facing lenient `include`
  behavior; ADK direct object listing explicitly uses `exclude`, matching the
  legacy strict filter.
- Validate listing limits before SAP I/O and continue using a bounded
  one-extra-row probe rather than unbounded quickSearch requests.
- Update `adt package list` and `adt get package --objects` so human output
  labels counts as returned rows with completeness evidence and JSON output
  contains structured listing metadata.
- Represent recursive listing as aggregate per-package evidence. Recursive
  output must not invent exact totals.

## Capabilities

### Modified Capabilities

- `adk`: adds additive package listing result contracts and preserves legacy
  bare-array methods.
- `adt-cli`: changes package listing presentation from implicit exact totals
  to explicit bounded returned-row evidence.

## Impact

- **Affected packages**: `adk`, `adt-services`, `adt-cli`, focused unit tests,
  and user-facing CLI documentation.
- **Out of scope**: live SAP/BTP validation, exact backend totals, pagination
  or exhaustive retrieval, unrelated quickSearch consumers, and changes to MCP
  tool behavior.
- **Compatibility**: existing `getObjects()`, `getSubpackages()`, and
  `getAllObjects()` return the same bare-array types. The metadata-preserving
  API is additive. The default missing-`packageName` policy for
  `listPackageObjectsBounded` remains lenient for existing service consumers.
