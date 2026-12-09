## ADDED Requirements

### Requirement: Mock transport delete is stateful and observable

The resettable mock ADT fixture server SHALL record DELETE requests in its
existing chronological request log and SHALL change fixture state for a known
addressed transport when handling
`DELETE /sap/bc/adt/cts/transportrequests/{transport}`. It SHALL NOT use a
route that always returns success while leaving all transport state untouched.
Unknown transports SHALL NOT receive faithful success evidence. Reset SHALL
restore the preloaded fixture state.

#### Scenario: Known transport deletion changes read-back state

- **WHEN** the mock server handles DELETE for a known fixture transport
- **THEN** subsequent GET for the same transport does not return that transport
  as present

#### Scenario: Request evidence remains available

- **WHEN** the mock server handles DELETE for a transport
- **THEN** the chronological request log records the DELETE method and exact
  addressed transport path

#### Scenario: Unknown transport does not produce vacuous success

- **WHEN** the mock server handles DELETE for a transport absent from its
  resettable fixture state
- **THEN** it does not report successful deletion as though a known transport
  had been removed

#### Scenario: Reset restores fixture state

- **WHEN** the mock server is reset after deletion
- **THEN** the deleted fixture transport is available again for subsequent
  isolated tests
