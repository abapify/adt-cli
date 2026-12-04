## ADDED Requirements

### Requirement: Service-key environment aliases

`resolveServiceKeyFromEnv()` SHALL resolve BTP service-key authentication
input from `ADT_SERVICE_KEY` or `COPILOT_ADT_SERVICE_KEY` without changing the
existing raw-JSON/file-path interpretation. `ADT_SERVICE_KEY` SHALL be the
canonical variable and SHALL take precedence when both variables are set.

#### Scenario: Canonical variable is used first

- **GIVEN** `ADT_SERVICE_KEY` and `COPILOT_ADT_SERVICE_KEY` contain different valid service keys
- **WHEN** `resolveServiceKeyFromEnv()` is called
- **THEN** it returns the destination for `ADT_SERVICE_KEY`

#### Scenario: Copilot alias is used as fallback

- **GIVEN** `ADT_SERVICE_KEY` is unset and `COPILOT_ADT_SERVICE_KEY` contains a valid service key
- **WHEN** `resolveServiceKeyFromEnv()` is called
- **THEN** it returns a service-key plugin destination

#### Scenario: No service-key environment input

- **GIVEN** neither `ADT_SERVICE_KEY` nor `COPILOT_ADT_SERVICE_KEY` is set
- **WHEN** `resolveServiceKeyFromEnv()` is called
- **THEN** it returns `null`
