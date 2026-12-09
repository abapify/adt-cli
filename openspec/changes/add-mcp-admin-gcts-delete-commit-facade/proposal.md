# Add gCTS Delete and Commit Facade Actions

## Why

The opt-in `sap_admin` facade already exposes typed read-only gCTS queries, configuration mutations, branch mutations, and repository create/clone/pull mutations. Repository delete and commit remain available only as fine-grained mutating tools. Agentic administration workflows need typed, statically documented delete and commit actions without opening the coarse generic gCTS surface, weakening destructive-delete or external-side-effects controls, or confusing ancillary repository identifiers with SAP policy evidence.

## What changes

- Add exactly two typed facade actions to `sap_admin`:
  - `gcts_delete_repo`
  - `gcts_commit`
- Extract the existing fine-grained delete and commit implementations into shared exact operations in `gcts-operations.ts`; make both fine-grained tools and facade executors thin adapters over those operations. Endpoint behavior is not forked.
- Preserve exact output JSON, endpoint selection/order, success serialization, and exact compatibility error prefixes `gcts_delete_repo failed:` and `gcts_commit failed:` for inputs valid under the stricter facade contract.
- Preserve exact delete behavior through `client.adt.gcts.repository.delete(rid)` and full `res` output.
- Preserve exact commit behavior: truthy `corrnr` commits exactly `[{ object: corrnr, type: 'TRANSPORT' }]`; otherwise objects is exactly `[{ object: (devc ?? rid).toUpperCase(), type: 'FULL_PACKAGE' }]`. The default message is `Transport <corrnr>` when truthy `corrnr`, otherwise `Export package <(devc ?? rid).toUpperCase()>`. The body is `message: args.message ?? defaultMsg`, `autoPush: 'true'`, `objects`, and `description` only when truthy, uses exactly `client.adt.gcts.commits.commit(rid, body)`, and returns full `res`.
- Require non-empty `rid` for both actions. Commit accepts optional non-empty `message`, `description`, `corrnr`, and `devc`; `corrnr` and `devc` are mutually exclusive. This non-empty optional/required validation and exclusivity are facade-only validation hardening because fine-grained compatibility schemas only require strings.
- Keep explicit static facade dispatch. Coarse `gcts`, repository push, branch delete, every other mutating gCTS action, and generic `operation`/`parameters` service dispatch remain unimplemented and fail closed.
- Bind delete exactly to `sap.gcts.repository.delete` and commit exactly to `sap.gcts.commit`, preserving existing fine-grained MCP and canonical CLI bindings. Delete remains risk class `destructive_delete`; commit remains risk class `external_side_effects`. The identities are not weakened to generic write and no divergent identities are created.
- Classify both actions as write in scope and destination/write-authority projections. Read-only authority does not admit them. Default read-only write-safety denies before client resolution; ordinary `allowWrites` still denies both. Delete additionally requires `allowDestructiveDelete`; commit additionally requires `allowExternalSideEffects`; cross-granular opt-ins do not admit the other action.
- Treat delete `rid` as ancillary-service invocation input rather than object/package/transport evidence. Commit is not purely ancillary: `corrnr` is exact transport evidence; without `corrnr` package evidence is exactly `devc ?? rid`; with `corrnr` package evidence remains absent. `message` and `description` are commit metadata, never copied into write-safety or audit input evidence. Unrelated fields and rejected generic control fields never become effective evidence.
- Use existing mock gCTS routes/fixtures only. The mock delete and commit routes are static/idempotent, so they prove endpoint/output parity only and do not claim stateful deletion, live SAP validation, or real git validation.

## Non-goals

- No coarse `gcts` facade action.
- No repository push or branch delete implementation.
- No generic `operation`/`parameters` service dispatch.
- No other admin/gCTS action.
- No new CLI command; canonical commands `gcts repo delete` and `gcts commit` already exist.
- No live SAP validation or fabricated stateful mock behavior.
