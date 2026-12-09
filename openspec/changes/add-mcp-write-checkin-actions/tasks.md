## Implementation

- [x] Extract the fine-grained MCP checkin adapter into `executeCheckinOperation` without changing its result projection.
- [x] Extend `SAP_WRITE_ACTIONS` exactly to `update_source`, `edit_method`, `checkin_dry_run`, `checkin_apply` in that order.
- [x] Add strict static-dispatch validation for the two checkin actions, including raw `dryRun`, unknown, irrelevant, source-write-only, and raw URI rejection before client resolution.
- [x] Map facade dry-run/apply actions to the shared helper with synthesized boolean `dryRun` input and unchanged pass-through options.
- [x] Bind both actions to the existing `sap.repository.checkin` inventory identity and add source-backed helper/facade evidence.
- [x] Preserve input-dependent write-safety behavior and conservative write operation classes; cover transport scope and fail-closed scoped execution.
- [x] Add fine-grained/facade output equality, validation ordering, apply input mapping, and real CLI↔MCP empty-directory parity coverage.
- [x] Pass request-scoped ADK context explicitly through MCP checkin and shared transport validation; cover client/lock context propagation.
- [x] Surface aborted/failed checkin applies as MCP tool errors while preserving structured partial-outcome JSON; reject padded object-type filters.
- [x] Update benchmark canonical truth and regenerate benchmark/generated documentation artifacts through their owning generators.
- [x] Run strict spec validation, focused tests, package verification, formatting, and diff whitespace checks; record mock-only evidence boundaries.
