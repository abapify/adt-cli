## ADDED Requirements

### Requirement: REST descriptor metadata reaches the HTTP adapter

The speci REST client SHALL copy endpoint descriptor metadata into
`HttpRequestOptions` when dispatching a typed operation. This pass-through
SHALL preserve existing descriptor and response type inference and SHALL NOT
interpret the metadata as schema, body, or response typing information.

#### Scenario: Descriptor metadata is visible to the adapter

- **GIVEN** a REST endpoint descriptor with metadata
- **WHEN** a generated typed client invokes the operation
- **THEN** the adapter receives that metadata on `HttpRequestOptions`

#### Scenario: Missing metadata remains absent

- **GIVEN** a REST endpoint descriptor without metadata
- **WHEN** a generated typed client invokes the operation
- **THEN** no synthetic endpoint-specific metadata is invented by the speci
  pass-through itself

#### Scenario: Response typing is unchanged

- **GIVEN** an endpoint using Inferrable response schemas and metadata
- **WHEN** the contract is compiled and invoked through the typed client
- **THEN** existing response type inference and runtime request construction
  remain unchanged apart from the additional metadata field
