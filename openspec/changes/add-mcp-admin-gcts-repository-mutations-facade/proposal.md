# Add gCTS Repository Mutation Facade Actions

## Why

The opt-in `sap_admin` facade already exposes typed read-only gCTS queries, typed gCTS configuration mutations, and typed branch mutations, but repository create/clone/pull operations remain available only as fine-grained mutating tools. Agentic administration workflows need typed, statically documented repository mutation actions without opening the coarse generic gCTS surface or weakening the transport-mutation gate.

## What changes

- Add exactly three typed transport-mutation-gated facade actions to `sap_admin`:
  - `gcts_create_repo`
  - `gcts_clone_repo`
  - `gcts_pull`
- Extract the existing fine-grained repository mutation implementations into shared exact operations in `gcts-operations.ts`; make both fine-grained tools and facade executors thin adapters over those operations. Endpoint behavior is not forked.
- Preserve exact output JSON, endpoint selection/order, success serialization, and exact compatibility error prefixes `gcts_create_repo failed:`, `gcts_clone_repo failed:`, and `gcts_pull failed:` for inputs valid under the stricter facade contract.
- Preserve exact create behavior: `repository` is `rid`; `data.rid` and `data.name` are `rid`; `vsid` uses nullish default `6IT`; `role` defaults to `SOURCE`; `type` defaults to `GITHUB`; `connection` is `ssl`; optional config entries are included only when truthy `startingFolder` or `vcsToken` are provided; output remains `res.repository ?? res.result ?? res`.
- Preserve exact clone behavior through `client.adt.gcts.repository.clone(rid)` and full `res`, and exact pull behavior through `client.adt.gcts.repository.pull(rid)` and full `res`.
- Require non-empty `rid` and `url` for create and non-empty `rid` for clone/pull. Optional create fields `vsid`, `startingFolder`, and `vcsToken` are non-empty when present; optional `role` is `SOURCE|TARGET`; optional `type` is `GITHUB|GIT`. This is facade-only validation hardening where fine-grained compatibility schemas only require strings.
- Keep explicit static facade dispatch. Coarse `gcts`, repository delete/push, branch delete, commit, every other mutating gCTS action, and generic `operation`/`parameters` service dispatch remain unimplemented and fail closed.
- Bind the actions exactly to existing write-safety identities `sap.gcts.repository.create`, `sap.gcts.repository.clone`, and `sap.gcts.repository.pull` alongside existing fine-grained MCP and canonical CLI bindings. The identities remain risk class `transport_mutation`; they are not weakened to generic write and no divergent identities are created.
- Classify all three actions as write in scope and destination/write-authority projections. Read-only authority does not admit them. Default read-only write-safety denies before client resolution; ordinary `allowWrites` without `allowTransportMutation` still denies; write plus transport-mutation opt-in admits valid input.
- Treat `rid`, `url`, `vsid`, `role`, `type`, `startingFolder`, and `vcsToken` as ancillary-service invocation input only: they are never projected as object/package/transport selectors and never become write-safety policy evidence. `vcsToken` is secret-sensitive and never enters write-safety or audit input evidence. Invalid generic facade fields rejected later must not become effective policy evidence first.
- Extend synthetic/mock test and CLI/MCP parity evidence. Canonical CLI commands `gcts repo create`, `gcts repo clone`, and `gcts repo pull` already exist and are not changed. No live SAP validation is claimed.

## Impact

- Affected specs: `adt-mcp`, `write-safety`
- Affected code: `packages/adt-mcp/src/lib/tools/gcts-operations.ts`, `gcts-tools.ts`, `sap-admin.ts`, `write-safety.ts`, `scope-catalogue.ts`; `packages/adt-services/src/write-safety/inventory-gcts.ts`; focused MCP/CLI tests.
- Generated evidence: benchmark projections and MCP documentation are regenerated through owning generators. No coarse gCTS surface or additional mutation action is added.
