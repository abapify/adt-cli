# Tasks

## 1. Shared certificate mutation operations

- [x] 1.1 Extract exact upload/delete mutation behavior into shared MCP certificate operation helpers.
- [x] 1.2 Convert fine-grained `upload_cert` and `delete_cert` into thin adapters while preserving registration, validation order, endpoint selection, output JSON, and exact error prefixes.

## 2. Facade implementation and validation

- [x] 2.1 Extend the implemented `sap_admin` enum in the exact required order.
- [x] 2.2 Add explicit static dispatch for exactly `certificates_upload` and `certificates_delete`.
- [x] 2.3 Add action-specific schemas and allowlists that reject cross-action, raw URI, unknown, irrelevant, and mutation-field leakage before client resolution.
- [x] 2.4 Require non-empty facade `context`, `applic`, `pem`, and `certId` as applicable before client resolution and document facade-only hardening.
- [x] 2.5 Update public action and field descriptions truthfully without implementing coarse or generic dispatch.

## 3. Safety and scope integration

- [x] 3.1 Classify exactly the two mutation actions as write in destination/scope admission; unknown/unimplemented actions remain fail-closed write.
- [x] 3.2 Bind facade upload/delete to the existing STRUST certificate write/delete inventory identities and add shared-operation evidence.
- [x] 3.3 Ensure policy input evidence excludes PEM and includes only the permitted exact routing-independent mutation identifiers.
- [x] 3.4 Preserve default read-only denial, general write upload enablement, destructive-delete delete enablement, and connect/disconnect transport-control behavior.

## 4. Evidence and regression coverage

- [x] 4.1 Add mock HTTP parity evidence comparing facade output exactly with fine-grained output for both mutation actions under required write-safety enablement.
- [x] 4.2 Cover exact endpoint/method evidence for SSLC/DFAULT upload and delete where practical with the existing mock harness.
- [x] 4.3 Cover validation rejection before client resolution for missing/empty mutation fields, cross-action fields, raw URI fields, unknown fields, and non-PEM upload input.
- [x] 4.4 Cover mutation error boundaries and exact fine-grained error-prefix parity.
- [x] 4.5 Extend write-safety, destination/scope, registration, audit/input-evidence, and HTTP coverage.
- [x] 4.6 Extend CLI↔MCP STRUST parity so facade equality makes CLI↔facade parity transitive while preserving CLI no-`-y` delete no-op semantics.

## 5. Specification, benchmark, documentation, and verification

- [x] 5.1 Create and strictly validate this OpenSpec change.
- [x] 5.2 Update benchmark projection/source language and regenerate benchmark artifacts through the owning target.
- [x] 5.3 Regenerate generated MCP docs through the owning generator and update hand-written README/website boundary text.
- [x] 5.4 Build the website because docs changed.
- [x] 5.5 Run focused tests, package test/typecheck/lint/build, benchmark check, format write/check, and diff whitespace check.
