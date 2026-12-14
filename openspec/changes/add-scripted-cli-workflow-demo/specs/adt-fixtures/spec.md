# ADT Fixtures Specification

## ADDED Requirements

### Requirement: Coherent program fixture for CLI workflow demo

The mock ADT server MUST expose the narrow fixture behavior needed for the
scripted program workflow demo to resolve, read, check out, and diff the same
mock program object.

#### Scenario: Program quick search fixture

- **WHEN** the mock server receives a quick-search request for the demo
  program fixture name
- **THEN** it returns a fixture response identifying that same program object
  and its ADT URI
- **AND** the response remains clearly synthetic or sanitized fixture evidence

#### Scenario: Program source fixture

- **WHEN** the mock server receives a source read for the demo program fixture
- **THEN** it returns deterministic ABAP source for that program identity
- **AND** unrelated object source routes continue to use their existing
  fixture behavior

#### Scenario: No broad SAP emulation

- **WHEN** fixture support is added for the demo
- **THEN** it is limited to the routes and object identity required by the
  five-step demo
- **AND** no real SAP system names, tenants, users, or transports are invented
