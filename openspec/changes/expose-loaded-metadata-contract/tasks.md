# Tasks

- [x] Add `AdkLoadedMetadataProvider` contract and type guard (`packages/adk/src/base/loaded-metadata.ts`)
- [x] Implement `metadataSnapshot()` on the schema-driven `AdkObject` hierarchy
- [x] Implement `metadataSnapshot()` on `AdkCrudSourceObject` (DDLS/DCLS/BDEF/SRVD), `AdkCdsSourceObject` (DSFD/DTEB), `AdkDdlExtension` (DDLX), and `AdkScalarFunctionImplementation` (DSFI)
- [x] Retain loaded binding metadata in `AdkServiceBinding` (SRVB) and expose it through the contract
- [x] Read discovery metadata exclusively through the contract in `transport-source-manifest`
- [x] Regression tests: shared contract test, per-family schema-shaped fixtures, negative metadata-only SRVB case
