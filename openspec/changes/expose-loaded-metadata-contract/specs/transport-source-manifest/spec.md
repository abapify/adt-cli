## ADDED Requirements

### Requirement: Discovery reads metadata through a typed loaded-metadata contract

ADK models that retain a loaded ADT metadata document SHALL expose it through the shared `metadataSnapshot()` contract, returning the inner object content below the model family's XML envelope key in the same shape as `AdkObject.dataSync`, or `undefined` when the object is not loaded. Transport source-manifest discovery SHALL read metadata exclusively through this contract and SHALL NOT reach into per-family private state or assume envelope keys.

#### Scenario: Source-backed CDS/RAP object exposes discovered components

- **GIVEN** a DDLS, DCLS, DDLX, BDEF, SRVD, DSFD, DTEB, or DSFI object whose loaded metadata carries a source component URI and a versions relation below its family envelope key
- **WHEN** source-history discovery inspects the loaded model
- **THEN** discovery reads the inner metadata document through `metadataSnapshot()` without knowing the envelope key
- **THEN** the source component URI and versions URI are discovered exactly as for schema-driven models

#### Scenario: Model has not been loaded

- **GIVEN** an ADK model whose load never completed or whose document carries no object content
- **WHEN** discovery inspects it
- **THEN** the contract yields no metadata
- **THEN** discovery reports `OBJECT_METADATA_UNAVAILABLE` exactly as before

### Requirement: Metadata-only objects reach an accurate no-source diagnostic

A metadata-only object such as SRVB SHALL retain its loaded metadata document and expose it through the same contract, so discovery reaches the object's real shape and reports a source-component diagnostic instead of a metadata-availability failure.

#### Scenario: Service binding loads successfully but exposes no source

- **GIVEN** an SRVB binding document that loaded without error and carries service and protocol references but no source component
- **WHEN** source-history discovery inspects the loaded model
- **THEN** discovery does not report `OBJECT_METADATA_UNAVAILABLE`
- **THEN** discovery reports `SOURCE_COMPONENTS_UNAVAILABLE` for the object
