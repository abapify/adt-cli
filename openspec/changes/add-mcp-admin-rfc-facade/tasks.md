# Tasks

## 1. Shared RFC operation

- [x] 1.1 Extract exact RFC invocation behavior into a shared MCP RFC operation helper.
- [x] 1.2 Convert fine-grained `call_rfc` into a thin adapter while preserving registration, client resolution, endpoint/client selection, output JSON, structured SOAP/transport errors, and exact generic error prefix.

## 2. Facade implementation and validation

- [x] 2.1 Extend the implemented `sap_admin` enum in the exact required order.
- [x] 2.2 Add explicit static dispatch for exactly `rfc`.
- [x] 2.3 Add action-specific schema and allowlist validation that rejects missing/empty `functionModule`, malformed `parameters`, cross-action, raw URI, unknown, irrelevant, and RFC-field leakage before client resolution.
- [x] 2.4 Update public action and field descriptions to document the typed RFC contract and facade-only non-empty validation hardening.

## 3. Safety and scope integration

- [x] 3.1 Bind `sap_admin/rfc` exactly to existing `sap.execution.rfc_call` with shared-operation evidence.
- [x] 3.2 Keep facade RFC write-safety input evidence empty and omit irrelevant generic control flags without copying RFC payload values.
- [x] 3.3 Verify default read-only denial, write-only denial, write plus external-side-effects admission, and unknown-action fail-closed behavior.
- [x] 3.4 Classify `rfc` as write in the server operation-class catalogue and preserve destination admission ordering.

## 4. Evidence and parity

- [x] 4.1 Add mock HTTP fine-vs-facade parity evidence for success and endpoint/client behavior.
- [x] 4.2 Add validation-order evidence before client resolution for malformed and cross-action inputs.
- [x] 4.3 Preserve or add generic error-boundary evidence for the exact `call_rfc failed:` prefix where practical.
- [x] 4.4 Extend existing CLI↔MCP RFC parity coverage so facade output equals fine-grained output and CLI↔facade parity is transitive.

## 5. Projection, docs, and verification

- [x] 5.1 Update benchmark projection and boundary prose truthfully, then regenerate/check benchmark artifacts.
- [x] 5.2 Regenerate/check generated MCP reference documentation and build website docs if generated output changes.
- [x] 5.3 Run strict OpenSpec validation, focused tests, package test/typecheck/lint/build gates, formatting checks, and `git diff --check`.
