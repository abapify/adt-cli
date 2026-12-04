# Support service-key environment aliases

## Why

Issue #72 requires programmatic and CLI callers to resolve BTP service-key
authentication from `COPILOT_ADT_SERVICE_KEY` as well as `ADT_SERVICE_KEY`.
The existing helper already parses service keys but reads only the canonical
`ADT_SERVICE_KEY` variable, so Copilot-injected secrets are invisible.

## What Changes

- `resolveServiceKeyFromEnv()` keeps `ADT_SERVICE_KEY` as the canonical
  highest-precedence variable.
- When it is unset or whitespace-only, the helper falls back to
  `COPILOT_ADT_SERVICE_KEY`.
- Existing raw-JSON and file-path input behavior is unchanged.
- `adt auth login` consumes the environment-resolved service key when no
  explicit `--service-key` or configured destination was selected.
- README usage documentation names both variables and the precedence rule.

## Impact

Scoped to `packages/adt-auth`, `packages/adt-cli` login dispatch, tests,
README, and this OpenSpec change. No secret value is logged or added to
fixtures. Successful service-key login intentionally persists the plugin
options in the local auth session for refresh fallback, matching the existing
file-based service-key login behavior; this is local user credential storage,
not repository persistence.
