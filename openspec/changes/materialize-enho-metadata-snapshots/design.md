## Context

SAP's `com.sap.adt.enho.model_3.62.1.jar` plugin evidence declares object type
`ENHO/XHH`, Atom category scheme `http://www.sap.com/wbobj/enhancements`, and
term `enhoxhh`; it also declares the ENHO AFF handler/model provider but does
not make the platform `wbobj2` path a public REST contract. The repository has
a typed enhoxhh envelope contract and fixture, an existing write-capable
`AdkBadi`, and an abapGit `ENHO` serializer. CTS rows often carry only the main
`ENHO` type, so subtype evidence must come from the transport row itself
(`wbtype` or a consistent enhoxhh object URI) before the object is eligible.

## Decisions

- Use ADT discovery for read-only metadata resolution, matching the exact
  plugin-declared Atom category. The legacy static enhoxhh contract remains
  only for the pre-existing write/source API surface; the new metadata load
  path records the discovery-resolved object URI after a successful read.
- Keep `AdkBadi` write-capable rather than moving it to the read-only base
  class. Add the standard loaded-metadata provider surface and a `load()` method
  without removing create/source/lock/delete behavior.
- Treat direct-row eligibility as a conjunctive evidence rule: original row
  `R3TR/ENHO`, same repository object identity, and consistent `ENHO/XHH`
  subtype evidence. Absence or contradiction is unsupported, never a guess.
- Serialize a minimal abapGit ENHO document. `BADI_IMPL` is a format mapping of
  the proven `ENHO/XHH` subtype; `SHORTTEXT` comes only from the typed metadata.
  No `IMPL` table is emitted unless implementation evidence exists, and this
  slice intentionally loads none.
- Keep the snapshot explicitly inexact: no source selections, no immutable
  version claims, no exact-head cache reuse, and no base-state fabrication.

## Risks / Mitigations

- **Risk:** ADT discovery omits enhoxhh on some systems. **Mitigation:** typed
  unsupported resolution before any object GET.
- **Risk:** the metadata envelope omits stable description/package evidence.
  **Mitigation:** fail closed during ADK validation or flow package resolution;
  do not invent serializer fields.
- **Risk:** ENHO/XHB rows look similar in CTS. **Mitigation:** require exact
  XHH evidence and validate the loaded response type exactly.
