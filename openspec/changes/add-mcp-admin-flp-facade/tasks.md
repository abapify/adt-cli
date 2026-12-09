# Tasks

## 1. Shared FLP operations

- [x] 1.1 Extract exact list catalogs, list groups, list tiles, and get tile behavior into shared MCP FLP operation helpers.
- [x] 1.2 Convert fine-grained FLP tools into thin adapters while preserving registration, output JSON, normalization, endpoint selection, and exact error prefixes.
- [x] 1.3 Keep catalog tile-list endpoint selection exactly on truthy `catalogId` in the shared compatibility implementation.

## 2. Facade implementation and validation

- [x] 2.1 Extend the implemented `sap_admin` enum in the exact required order.
- [x] 2.2 Add explicit static dispatch for exactly the four typed FLP actions.
- [x] 2.3 Add action-specific schemas and allowlists that reject cross-action, raw URI, unknown, and irrelevant input before client resolution.
- [x] 2.4 Reject empty facade `catalogId` and missing/empty facade `tileId` before client resolution and document this facade-only hardening.
- [x] 2.5 Update public action and field descriptions truthfully without implementing coarse `flp` or generic `operation`/`parameters` dispatch.

## 3. Safety and scope integration

- [x] 3.1 Classify exactly the four facade FLP actions as reads; unknown/unimplemented actions remain fail-closed write.
- [x] 3.2 Add exact read/none write-safety inventory bindings and source evidence for the shared FLP implementations.
- [x] 3.3 Preserve connect/disconnect transport-control inventory classification and carveout behavior.
- [x] 3.4 Preserve raw URI rejection, destination admission ordering, and scoped execution machinery.

## 4. Evidence and regression coverage

- [x] 4.1 Add mock HTTP parity evidence comparing facade output exactly with fine-grained output for all four actions.
- [x] 4.2 Cover tile listing with and without `catalogId` and assert endpoint selection through mock request evidence.
- [x] 4.3 Cover validation rejection before client resolution for irrelevant fields, empty `catalogId`, missing/empty `tileId`, raw URI fields, and unknown fields.
- [x] 4.4 Cover at least one error boundary and exact fine-grained error-prefix parity.
- [x] 4.5 Extend write-safety, destination/scope, and registration enum coverage.

## 5. Specification, benchmark, and documentation

- [x] 5.1 Create this OpenSpec change and validate it strictly.
- [x] 5.2 Replace the projection-only coarse `flp` action with exact typed FLP actions while keeping gcts/rfc/certificates/generic dispatch projection-only.
- [x] 5.3 Regenerate benchmark artifacts through the owning target.
- [x] 5.4 Update hand-written MCP/README/website boundaries and regenerate generated MCP docs through the owning generator.
- [x] 5.5 Build the website because generated docs changed, then run required tests, typecheck, lint, build, format, and diff checks.
