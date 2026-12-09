## Why

The benchmarked end-state write facade models a safe two-phase local checkin as `sap_write(checkin_dry_run)` followed by `sap_write(checkin_apply)`, but the production facade previously implemented only source replacement actions. The fine-grained MCP `checkin` tool and canonical CLI already share `CheckinService`; the facade needs to reuse that exact behavior rather than fork planning or apply logic.

## What Changes

- Extract the fine-grained MCP checkin adapter into a shared MCP operation helper and keep both the fine-grained tool and facade as thin adapters over it.
- Pass a request-scoped ADK context explicitly through checkin so concurrent HTTP sessions cannot cross-apply another session's SAP client.
- Preserve structured checkin outcome JSON while marking aborted/failed applies as MCP tool errors on both fine-grained and facade surfaces.
- Implement exactly `sap_write` actions `checkin_dry_run` and `checkin_apply`, in that order after `update_source` and `edit_method`.
- Reject raw `dryRun` for facade checkin actions because the action name encodes the phase; contradictory input would be ambiguous.
- Validate checkin action input strictly before client resolution or SAP/local I/O, including rejection of source-write-only fields, raw object URI fields, unknown fields, and irrelevant fields.
- Bind both facade actions to the existing `sap.repository.checkin` write-safety inventory identity without duplicating that identity.
- Synthesize exact write-safety input semantics (`dryRun=true` for `checkin_dry_run`, `dryRun=false` for `checkin_apply`) while preserving explicit boolean `activate` input.
- Classify both facade actions conservatively as write for operation-class and destination admission, even though write-safety may admit `checkin_dry_run` as documented non-mutating behavior.
- Update parity, write-safety, destination/scoped, benchmark, and generated documentation evidence truthfully.

## Non-goals

- `create_object_with_source`, `delete_object`, `clone_object`, and every other unimplemented facade action remain unimplemented and projection-only.
- No live SAP/BTP validation is claimed. All evidence is mock, fixture, or unit coverage.
- Rich object apply parity is not expanded beyond what the existing mock harness truthfully supports; empty-directory apply is documented as no-object execution evidence.

## Impact

- Affected spec: `adt-mcp-write-facade` (new delta)
- Affected code: `packages/adt-mcp`, `packages/adt-services` inventory metadata, `packages/adt-cli` parity tests.
- Compatibility: fine-grained MCP `checkin` returns the same intentionally narrow projection. Canonical CLI JSON remains the broader `CheckinResult` compatibility shape.
