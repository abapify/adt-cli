## ADDED Requirements

### Requirement: One shared transport delete mutation exists

`CtsTransportLifecycleService.delete` SHALL be the single shared mutation
implementation for canonical CLI `adt cts tr delete`, fine-grained MCP
`cts_delete_transport`, and facade `sap_transport/delete`. It SHALL trim and
uppercase input like adjacent lifecycle mutations, reject an empty normalized
identifier before SAP I/O, delegate through
`client.services.transports.delete`, propagate errors, and return exactly
`{status:'deleted', transport}` with the normalized transport.

#### Scenario: Shared service normalizes and delegates once

- **WHEN** delete receives a padded lowercase transport identifier
- **THEN** it invokes the existing client transport delete service exactly once
  with the trimmed uppercase transport identifier

#### Scenario: Empty transport fails before SAP I/O

- **WHEN** delete receives a blank or whitespace-only transport identifier
- **THEN** it rejects before invoking the client transport delete service

#### Scenario: Errors propagate unchanged

- **WHEN** the existing client transport delete service rejects
- **THEN** the shared lifecycle delete operation propagates that failure
  without converting it into success

#### Scenario: Canonical shared result shape is exact

- **WHEN** delete succeeds
- **THEN** the result is exactly `{status:'deleted', transport}` and contains
  no additional fields

### Requirement: Delete uses the existing typed contract path without locks

Transport deletion SHALL delegate through the existing client transport service
and typed `DELETE /sap/bc/adt/cts/transportrequests/{transport}` contract
path. The implementation SHALL NOT introduce lock or unlock semantics because
the existing ADK delete method and typed DELETE contract do not use them. It
SHALL NOT invent additional SAP behavior, model reads, or low-level endpoint
bypasses.

#### Scenario: No lock behavior is invented

- **WHEN** shared delete executes
- **THEN** it performs no lock or unlock orchestration and uses the existing
  typed delete contract path

#### Scenario: No model read is required for the result

- **WHEN** shared delete succeeds
- **THEN** the normalized input transport is used because no model-confirmed
  transport value exists on the source-backed delete path

### Requirement: Delete evidence remains fixture-scoped

Shared-service, CLI, and MCP evidence for delete SHALL be limited to unit
tests, resettable mock fixtures, typed contract/static registration evidence,
and request logs unless separately validated. It SHALL NOT be represented as
live SAP or BTP validation.

#### Scenario: Evidence boundary is explicit

- **WHEN** delete implementation evidence is reported
- **THEN** it is identified as mock/fixture/static-registration evidence rather
  than live SAP or BTP validation
