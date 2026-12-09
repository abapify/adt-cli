# Tasks

## 1. Shared certificate operations

- [x] 1.1 Extract exact PSE-list and certificate-list behavior into shared MCP certificate operation helpers.
- [x] 1.2 Convert fine-grained `list_pses` and `list_certs` into thin adapters while preserving registration, output JSON, endpoint selection, and exact error prefixes.
- [x] 1.3 Keep certificate upload/delete behavior outside the shared read-operation seam and outside this facade slice.

## 2. Facade implementation and validation

- [x] 2.1 Extend the implemented `sap_admin` enum in the exact required order.
- [x] 2.2 Add explicit static dispatch for exactly `certificates_list_pses` and `certificates_list`.
- [x] 2.3 Add action-specific schemas and allowlists that reject cross-action, raw URI, certificate-mutation, unknown, and irrelevant input before client resolution.
- [x] 2.4 Require non-empty facade `context` and `applic` for `certificates_list` before client resolution and document this facade-only hardening.
- [x] 2.5 Update public action and field descriptions truthfully without implementing coarse `certificates` or generic `operation`/`parameters` dispatch.

## 3. Safety and scope integration

- [x] 3.1 Classify exactly the two certificate read actions as reads; unknown/unimplemented actions remain fail-closed write.
- [x] 3.2 Add exact read/none write-safety inventory bindings and source evidence for the shared certificate implementations.
- [x] 3.3 Preserve connect/disconnect transport-control inventory classification and carveout behavior.
- [x] 3.4 Preserve raw URI rejection, destination admission ordering, and scoped execution machinery.

## 4. Evidence and regression coverage

- [x] 4.1 Add mock HTTP parity evidence comparing facade output exactly with fine-grained output for both actions.
- [x] 4.2 Cover exact endpoint evidence for `/sap/bc/adt/system/security/pses` and `/sap/bc/adt/system/security/pses/SSLC/DFAULT/certificates` through mock request evidence.
- [x] 4.3 Cover validation rejection before client resolution for irrelevant fields, certificate mutation fields, missing/empty `context`/`applic`, raw URI fields, and unknown fields.
- [x] 4.4 Cover at least one certificate error boundary and exact fine-grained error-prefix parity.
- [x] 4.5 Extend write-safety, destination/scope, and registration enum coverage.
- [x] 4.6 Extend existing CLI↔MCP STRUST parity coverage so facade output equals fine-grained output and CLI↔facade parity is transitive mock evidence.

## 5. Specification, benchmark, and documentation

- [x] 5.1 Create this OpenSpec change and validate it strictly.
- [x] 5.2 Replace the projection-only coarse `certificates` action with exact typed certificate actions while keeping certificate mutations, gcts/rfc, and generic dispatch projection-only or unimplemented.
- [x] 5.3 Regenerate benchmark artifacts through the owning target.
- [x] 5.4 Update hand-written MCP/README/website boundaries and regenerate generated MCP docs through the owning generator.
- [x] 5.5 Build the website because generated docs changed, then run required tests, typecheck, lint, build, format, and diff checks.
