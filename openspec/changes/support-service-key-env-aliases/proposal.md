# Support service-key environment aliases

## Why

Issue #72 requires programmatic and CLI callers to resolve BTP service-key
authentication from `COPILOT_ADT_SERVICE_KEY` as well as `ADT_SERVICE_KEY`.
The existing helper already parses service keys but reads only the canonical
`ADT_SERVICE_KEY` variable, so Copilot-injected secrets are invisible.

## What Changes

- `resolveServiceKeyFromEnv()` keeps `ADT_SERVICE_KEY` as the canonical
  highest-precedence variable.
- When it is unset, the helper falls back to `COPILOT_ADT_SERVICE_KEY`.
- Existing raw-JSON and file-path input behavior is unchanged.
- README usage documentation names both variables and the precedence rule.

## Impact

Scoped to `packages/adt-auth` tests, implementation, README, and this
OpenSpec change. No secret value is logged, persisted, or added to fixtures.
