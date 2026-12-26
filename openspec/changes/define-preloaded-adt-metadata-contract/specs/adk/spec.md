## ADDED Requirements

### Requirement: Lightweight preloaded input requires a validated family envelope

Lightweight hybrid ADK models that expose typed loaded metadata SHALL populate that state from constructor or factory input only when the record contains exactly one recognized family-specific ADT metadata envelope object. The inner document SHALL be non-empty, carry schema-required core `name` and `type` evidence, match evidence-backed family type knowledge where owned, and agree case-insensitively with any outer constructor `name`.

#### Scenario: Validated family envelope hydrates typed loaded state

- **GIVEN** lightweight constructor or `getWithData()` input contains exactly one recognized family envelope such as `ddlSource`, `blueSource`, `serviceBinding`, or `enhancementImplementation`
- **AND** the inner document is non-empty and carries consistent core `name` and `type` evidence
- **WHEN** the model is constructed
- **THEN** the inner document populates the model's typed loaded metadata state
- **THEN** `metadataSnapshot()` exposes that inner document without requiring the consumer to know the envelope key

#### Scenario: Ambiguous or contradictory envelope evidence fails loudly

- **GIVEN** preloaded input carries multiple recognized object-valued envelope keys, an empty envelope document, missing core `name` or `type` evidence, an ADT type outside the target family's evidence-backed accepted types, or contradictory outer and inner object names
- **WHEN** the model is constructed
- **THEN** construction fails loudly
- **THEN** the invalid evidence is not silently ignored or partially loaded

### Requirement: Flat deserialization projections are not typed loaded metadata

Flat records, including abapGit XML mappings and AFF JSON projections, SHALL be classified as deserialization input even when they contain metadata-like fields. Such input SHALL NOT populate `metadataSnapshot()`, `dataSync`, or state consumed as validated loaded ADT metadata. It MAY remain available to deserialization-facing convenience getters that expose constructor metadata projections.

#### Scenario: Flat abapGit/AFF projection is not loaded metadata

- **GIVEN** lightweight constructor or `getWithData()` input is a flat abapGit/AFF projection with metadata-like fields but no recognized ADT metadata envelope object
- **WHEN** the model is constructed
- **THEN** the input may establish the object identity and deserialization-facing convenience getter values
- **THEN** `metadataSnapshot()` remains undefined
- **THEN** `dataSync` behaves exactly as for an object whose metadata has not been loaded

### Requirement: ENHO preloaded metadata uses exact validated XHH evidence

`AdkBadi` SHALL hydrate constructor/factory input only from the `enhancementImplementation` ADT envelope and SHALL validate it with the same object-name, exact `ENHO/XHH` type, and package-assignment evidence required by `load()`. Partial abapGit ENHO mappings SHALL NOT populate typed loaded metadata, exact type evidence, or package state.

#### Scenario: Validated ENHO/XHH envelope is preloaded

- **GIVEN** constructor or `getWithData()` input contains an `enhancementImplementation` envelope for the same object name
- **AND** the inner document carries exact `ENHO/XHH` type evidence and a package assignment
- **WHEN** an `AdkBadi` is constructed
- **THEN** the validated inner metadata populates `metadataSnapshot()` and `dataSync`
- **THEN** description and package getters reflect the validated metadata

#### Scenario: Partial ENHO abapGit input remains unloaded

- **GIVEN** constructor or `getWithData()` input is a flat abapGit ENHO mapping without an `enhancementImplementation` ADT envelope
- **WHEN** an `AdkBadi` is constructed
- **THEN** the object name is available
- **THEN** typed loaded metadata, exact type evidence, and package evidence remain absent

#### Scenario: ENHO envelope lacks required evidence

- **GIVEN** constructor or `getWithData()` input contains an `enhancementImplementation` envelope whose object identity, exact `ENHO/XHH` type, or package assignment is missing or contradictory
- **WHEN** an `AdkBadi` is constructed
- **THEN** construction fails closed and no partial loaded metadata state is exposed
