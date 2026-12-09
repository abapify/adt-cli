# Design

## Static typed dispatch

`sap_admin` remains an explicit typed partial facade. Each of the six gCTS read
actions is a static switch branch that invokes one shared operation
implementation. The implementation does not introduce generic service
`operation`/`parameters` dispatch and never uses action names as dynamic
endpoint or function keys.

## Shared exact operations

The shared gCTS operation module owns exact behavior previously embedded in
fine-grained handlers:

1. resolve the ADT client with `resolveClient(ctx, args, extra)`;
2. invoke the same gCTS repository, branch, log, or config endpoint;
3. serialize success with the same result fallback rules and pretty-printed
   JSON;
4. preserve exact `gcts_list_repos failed:`, `gcts_get_repo failed:`,
   `gcts_list_branches failed:`, `gcts_log failed:`, and `gcts_config failed:`
   prefixes.

The mixed fine-grained `gcts_config` operation remains one exact compatibility
implementation for `get`/`set`/`unset`/`list`; the facade invokes only `get`
and `list`. This does not implement facade mutation actions and does not create
a divergent write identity.

## Facade-only validation hardening

The facade contract is intentionally stricter than weak compatibility schemas.
`gcts_list_repos` accepts only connection/session routing fields. The other
five actions accept routing fields plus required non-empty `rid`;
`gcts_config_get` also requires non-empty `key`. Every input valid under this
contract follows exact fine-grained behavior. Missing, malformed, empty,
cross-action, irrelevant, unknown, mutation, and raw URI input is rejected
before client resolution or SAP I/O and is never silently stripped.

`rid` and `key` are ancillary-service routing identifiers. They are not SAP
repository object names, object types, package selectors, or transport policy
evidence.

## Safety and destination admission

All six implemented actions are read operations in the operation-class
catalogue and destination/write-authority projections. The four non-config
reads use the existing exact admin facade read inventory identity. The two
config reads use the existing exact `control.read.gcts_config` identity. Unknown
or unimplemented names, including coarse `gcts`, mutating gCTS names,
`gcts_config_set`, and `gcts_config_unset`, remain fail-closed write/unknown.
Registration-time admission, destination admission, audit recording, scoped
execution wrapping, and connect/disconnect ordering are unchanged.

## Evidence boundary

Mock gCTS routes are synthetic in-process fixtures. They are sufficient to
compare exact endpoint usage and output equality but are not evidence of live
SAP/BTP availability or real gCTS semantics. CLI parity is transitive through
exact fine-grained equality. Canonical CLI commands already exist and no CLI
surface is added. The CLI has no direct `repo get` command; `config list` is
the nearest CLI repository-metadata evidence.
