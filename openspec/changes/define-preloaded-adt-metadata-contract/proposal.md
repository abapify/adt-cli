# Define preloaded-data semantics for lightweight hybrid ADK models

## Why

`AdkFactory.getWithData()` is used both for schema-driven constructor data and
for flat abapGit/AFF deserialization projections. Lightweight hybrid CDS/RAP
and ENHO models did not define which of those records are validated loaded ADT
metadata. As a result some models treated partial format projections as loaded
metadata, while `AdkBadi` ignored constructor data entirely. That ambiguity can
make discovery or serializers consume deserialization input as if it were
validated SAP metadata.

## What Changes

- Define one conservative preloaded-data contract for lightweight hybrid ADK
  models: only a single family-specific ADT metadata envelope whose inner
  document carries the schema-required `adtcore` object identity evidence
  (`name` and `type`) may populate typed loaded state.
- Flat abapGit/AFF projections remain deserialization input. They may continue
  to drive deserialization-facing metadata getters, but they SHALL NOT populate
  `metadataSnapshot()` or `dataSync`.
- Contradictory, ambiguous, empty, wrong-family-type, or core-incomplete
  envelope evidence fails loudly instead of being silently classified.
- Hydrate `AdkBadi` constructor/factory input only through the validated
  `enhancementImplementation` envelope and the same exact ENHO/XHH validation
  used by `load()`; partial ENHO abapGit data stays out of typed loaded state.

## Capabilities

### Modified Capabilities

- `adk`: preloaded lightweight hybrid model input has explicit loaded-metadata
  versus deserialization-projection semantics.

## Impact

- **Affected packages**: `adk` only.
- **Compatibility**: schema-driven CLAS/INTF/FUGR constructor behavior is
  unchanged. Lightweight CDS/RAP deserialization-facing getters continue to
  expose flat projection evidence, but the typed loaded-metadata contract now
  excludes that partial input. Validated envelope hydration becomes consistent
  across the lightweight hybrid models that expose `metadataSnapshot()`.
- **Validation**: focused factory/constructor regression tests cover positive
  validated-envelope hydration, negative flat-projection input, contradictory
  or incomplete envelope evidence, and exact ENHO/XHH validation.
