# Spec — Transaction AFF Validation

## ADDED Requirements

### Requirement: upstream transaction AFF scalar constraints

Transaction AFF v1 read validation SHALL enforce upstream structural constraints for recognized fields, including primitive type, enum membership, string lengths, numeric dynpro patterns, array item shape, and fields required inside a family-specific object when that object is present.

#### Scenario: malformed recognized scalar is rejected

- **WHEN** transaction AFF JSON has a recognized field with the wrong primitive type, an unknown enum value, excessive string length, or a non-numeric dialog/report dynpro
- **THEN** validation fails closed with `TransactionAffValidationError`

#### Scenario: present family object misses an upstream-required field

- **WHEN** a present `dialogTransaction` object omits `stvMaintenanceMode`, a present `parameterTransaction` object omits `parParentTransactionCode`, a present `ooTransaction` object omits `className` or `methodName`, or a present `variantTransaction` object omits `varParentTransactionCode`
- **THEN** validation fails closed with `TransactionAffValidationError`

#### Scenario: upstream example is accepted as shape evidence

- **WHEN** the centralized upstream SAP/abap-file-formats parameter transaction example is parsed
- **THEN** validation accepts it as AFF v1 shape evidence without claiming live SAP behavior

### Requirement: forward-compatible transaction AFF reads

Transaction AFF v1 read validation SHALL preserve unknown root and nested properties instead of enforcing upstream `additionalProperties: false` boundaries.

#### Scenario: unknown extension is preserved

- **WHEN** otherwise valid transaction AFF JSON contains an unknown root property or an unknown property inside a recognized object
- **THEN** validation accepts the document and preserves the unknown extension uninterpreted

#### Scenario: family consistency is not invented

- **WHEN** a valid AFF document declares a transaction family without the matching optional family object, or contains another structurally valid family object
- **THEN** validation applies only the upstream object-local requirements and does not invent cross-field live-SAP consistency rules
