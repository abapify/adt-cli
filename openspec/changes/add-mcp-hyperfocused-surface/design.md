# Design: hyperfocused MCP surface

## Shape

`hyperfocused` is an additional explicit surface selection. Registration stays centralized in `tools/index.ts`. The hyperfocused registry contains only `sap`; facade and fine-grained registration functions are not invoked in this mode.

The public `sap` schema is intentionally compact: one required enum carries fully qualified canonical identities (`<facade-operation>.<action>`), while broad optional fields exist only for transport of action-specific arguments. This reduces discovery token/byte cost at the cost of schema guidance. Runtime validation is not weakened: a registered Zod refinement/overwrite seam canonicalizes the fully qualified identity into `(operation, action)` and applies the exact object schema exposed by the corresponding canonical facade registration before the write-safety handler wrapper can observe input. Dispatch then invokes the existing facade `execute*Action` path with the unqualified action. Those paths already perform exact action-specific validation before client resolution or SAP I/O.

## Canonical matrix

The enum is constructed mechanically from the canonical scope-catalogue action matrix for `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`; deriving from the catalogue avoids a registration/policy circular dependency. Tests compare it directly to the exported canonical operation list, the catalogue, and every exported `SAP_*_ACTIONS` constant, and reject duplicates, missing entries, or extras. Fine-grained-only operations are not admitted.

## Write safety and discovery

The write-safety interception path canonicalizes universal input before constructing invocations. Policy evaluation, audit evidence, runtime type expansion, transport-control carveouts, and input projections therefore observe the underlying canonical facade operation/action (`sap_write`/`delete_object`, for example), never a new `sap` policy identity. The denial result and runtime context use that canonical identity. Direct invocation remains authoritative even if discovery is stale.

Static tools/list deny projection uses the same canonical identity. For `sap`, exact/prefix deny matchers prune fully qualified entries after translating each advertised entry back to its operation/action pair. An operation-only deny for a canonical facade operation removes all entries for that operation; when nothing remains, `sap` is omitted. `sap` itself is not added to the operation catalogue and is invalid as a deny identity in production surface validation. Canonical facade identities are valid for hyperfocused; fine-grained-only identities remain invalid because they cannot be served by the surface.

## Boundaries

Destination/scoped execution depends on per-tool classes and destination discovery projection that are not yet defined for a universal multiplexed tool. This slice rejects `toolSurface: 'hyperfocused'` combined with `destinationRegistry` during server construction. That is a deliberate fail-closed boundary, not silent degradation.

There is no CLI parity command to implement: the change composes MCP tool registration only and does not alter the shared service layer or command surface.

## Secret-sensitive evidence

No input-evidence rules are copied or broadened. Canonicalization occurs before the existing evidence projection so the same omission/allowlist rules that apply to facade actions continue to apply. Credentials, source bodies, certificate payloads, VCS tokens, and commit metadata remain outside audit/write-safety input evidence.
