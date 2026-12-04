## ADDED Requirements

### Requirement: Login consumes service-key environment input

`adt auth login` SHALL use `resolveServiceKeyFromEnv()` when `--service-key`
is not supplied and no explicitly selected configured destination was used.
Environment-provided service keys SHALL enter the same service-key login flow
as file-based keys, including system-id derivation and OAuth callback options.

#### Scenario: Copilot environment secret starts service-key login

- **GIVEN** `--service-key` is absent and `COPILOT_ADT_SERVICE_KEY` contains a valid service key
- **AND** no explicitly selected configured destination was used
- **WHEN** `adt auth login` runs
- **THEN** it authenticates through the service-key plugin flow rather than ignoring the environment secret

#### Scenario: Explicit service-key path wins

- **GIVEN** `--service-key` is supplied and service-key environment variables are also set
- **WHEN** `adt auth login` runs
- **THEN** it uses the explicit `--service-key` input
