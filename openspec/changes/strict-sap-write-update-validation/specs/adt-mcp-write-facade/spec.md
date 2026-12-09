## ADDED Requirements

### Requirement: Source-write facade actions enforce an exact action-specific key boundary

The `sap_write` actions `update_source` and `edit_method` SHALL reject every
input key outside their exact action-specific contract before client
resolution or SAP I/O, using the shared facade-validation exact-key allowlist
seam and its canonical error format rather than duplicated validation logic.

#### Scenario: Exact accepted key contract

- **WHEN** the action-specific contract for `update_source` or `edit_method`
  is evaluated
- **THEN** the accepted keys are exactly the routing keys (`action`,
  `destination`, `baseUrl`, `client`, `username`, `password`, `systemId`),
  `objectName`, optional `objectType`, `sourceCode`, `lintBeforeWrite`,
  `lintPreset`, `transport`, and — for `edit_method` only — `methodName`

#### Scenario: Valid action-specific input is accepted unchanged

- **WHEN** either source-write action receives only keys from its exact
  action-specific contract with valid values
- **THEN** validation passes and behavior matches the fine-grained
  compatibility behavior exactly as before this boundary existed

#### Scenario: methodName remains rejected for update_source and accepted for edit_method

- **WHEN** `update_source` receives `methodName`
- **THEN** validation rejects the call before client resolution
- **WHEN** `edit_method` receives `methodName` with otherwise valid input
- **THEN** validation accepts the key boundary and dispatch proceeds exactly
  as before

### Requirement: Cross-action and unknown keys fail closed on source-write actions

Cross-action fields SHALL be rejected before client resolution, including
creation-only fields (`description`, `packageName`), clone source/target
fields, checkin-only fields (`sourceDir`, `format`, `rootPackage`,
`objectTypes`, `unlock`, `abapLanguageVersion`, raw `dryRun`), and activation
fields (`activate`). Truly unknown keys SHALL fail closed identically. Raw
`objectUri` and `objectUris` escape hatches SHALL remain rejected.

#### Scenario: Cross-action input is rejected before client resolution

- **WHEN** `update_source` or `edit_method` receives a creation-only,
  deletion/clone, checkin-only, or activation field alongside otherwise valid
  input
- **THEN** validation rejects the call before client resolution or SAP I/O
  with an error naming the rejected key

#### Scenario: Truly unknown keys are rejected before client resolution

- **WHEN** either source-write action receives a key that no facade action
  defines
- **THEN** validation rejects the call before client resolution or SAP I/O
  with the same canonical error format used for cross-action fields

#### Scenario: Raw object URI escape hatches remain rejected

- **WHEN** either source-write action receives `objectUri` or `objectUris`
- **THEN** the call is rejected before client resolution or SAP I/O, either
  by MCP-level union input validation or by the facade boundary; both layers
  are deterministic pre-client-resolution fail-closed boundaries

### Requirement: Source-write validation ordering is fixed and deterministic

Validation for `update_source` and `edit_method` SHALL complete in a fixed
order: exact-key allowlist rejection first, then action-specific schema
validation, then client resolution, then any SAP I/O. No client factory SHALL
be invoked for input that fails the key boundary or schema validation. The
boundary SHALL NOT tighten valid-input whitespace/padding semantics.

#### Scenario: No client resolution for invalid keys

- **WHEN** a source-write facade call carries any non-action-specific key
- **THEN** the client factory is never invoked for that call

#### Scenario: Write-safety and destination enforcement remain in place

- **WHEN** a source-write facade call passes validation
- **THEN** dispatch remains subject to the existing write-safety,
  destination, scoped-execution, audit, and effective-transport enforcement
  wrappers exactly as before
