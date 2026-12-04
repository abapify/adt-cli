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

#### Scenario: Explicit SID overrides the environment service-key system id

- **GIVEN** `--sid` names a system that is not a configured destination
- **AND** a service-key environment variable contains a valid service key
- **WHEN** `adt auth login` runs
- **THEN** it uses the environment service key and treats the explicit `--sid` as the login system id, matching the existing service-key `--sid` override semantics
