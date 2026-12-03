# Expose a typed loaded-metadata contract for CDS/RAP discovery

## Why

Transport source-manifest discovery reported `OBJECT_METADATA_UNAVAILABLE`
for every CDS/RAP family object (DDLS, BDEF, DDLX, DCLS, SRVD, DSFD, DTEB,
DSFI, SRVB) even when the metadata load succeeded. The lightweight CDS/RAP
models store fetched metadata in protected/private per-family state while
discovery only understood the schema-driven `AdkObject` `data`/`dataSync`
shape, so the adapter shapes never met. The defect is a missing shared
metadata contract, not missing object registration.

## What Changes

- Add `AdkLoadedMetadataProvider` (`metadataSnapshot()`) to `@abapify/adk` —
  one typed accessor returning the loaded inner ADT metadata document in the
  same shape as `AdkObject.dataSync`, independent of per-family envelope keys.
- Implement it in both model families: the schema-driven `AdkObject`
  hierarchy and the lightweight CDS/RAP source objects
  (`AdkCrudSourceObject`, `AdkCdsSourceObject`, `AdkDdlExtension`,
  `AdkScalarFunctionImplementation`).
- `AdkServiceBinding` (SRVB) retains its fetched binding metadata on `load()`
  instead of discarding it, and exposes the same contract. SRVB stays
  metadata-only by design: discovery now reaches a precise
  `SOURCE_COMPONENTS_UNAVAILABLE` diagnostic instead of the misleading
  `OBJECT_METADATA_UNAVAILABLE`.
- Transport source-manifest discovery reads metadata exclusively through the
  typed contract instead of duck-typing `data`/`dataSync`.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: metadata discovery uses the typed
  loaded-metadata contract; metadata-only objects reach an accurate
  no-source diagnostic.

## Impact

- **Affected packages**: `adk` only. CLI, MCP, and downstream integrations
  consume the same discovery API with unchanged signatures.
- **Compatibility**: `metadataSnapshot()` is additive. Discovery no longer
  accepts duck-typed `data`/`dataSync` model-likes; the shipped ADK models
  that retain loaded ADT metadata implement the contract, while source-only
  model types remain outside discovery's metadata contract.
- **Validation**: schema-shaped fixtures prove `sourceUri`/versions-link
  discovery per source-backed family (DDLS, DCLS, DDLX, BDEF, SRVD, DSFD,
  DTEB, DSFI); a negative fixture proves the metadata-only SRVB diagnostic.
