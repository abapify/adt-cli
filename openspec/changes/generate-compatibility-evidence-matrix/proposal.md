## Why

The website currently has no generated, evidence-bound compatibility matrix.
Compatibility statements are easy to overclaim because object-type registration,
AFF file-format round-trips, generic object tools, and native typed lifecycle
implementations are different kinds of evidence. A publishable matrix must make
those boundaries machine-visible instead of relying on hand-maintained marketing.

## What Changes

- Define a conservative compatibility model that separates native typed support,
  generic fallback support, source-backed but unproven support, unsupported or
  unknown states, and evidence levels (`none`, `source`, `fixture`, `mock`,
  `live`).
- Generate a versioned public JSON artifact at
  `website/static/compatibility-matrix.json` from repository evidence.
- Generate `website/docs/compatibility.md` through the existing `docs-gen`
  freshness pipeline and add it to navigation and introduction/proof links.
- Build the row universe as the union of ADK-registered ADT types and official
  AFF types; keep AFF file-format evidence separate from ADT lifecycle reachability.
- Detect CLI, MCP, SDK/ADK, REST, and TUI support conservatively from concrete
  implementation evidence and explicit machine-readable metadata. Registration,
  generic URI tools, and write-safety aggregate object types do not count as
  native per-surface typed support.
- Record live SAP evidence as explicitly absent; no runtime verification or live
  compatibility claim is made.

## Capabilities

### New Capabilities

- `compatibility-evidence-matrix`: Generated, machine-readable and human-readable
  object compatibility evidence with explicit support and evidence semantics.

### Modified Capabilities

None.

## Impact

- Affected packages/areas: `tools/docs-gen`, `website`, `packages/adt-plugin-gcts`
  evidence reuse, and source surfaces in `packages/adk`, `packages/adt-cli`,
  `packages/adt-mcp`, `packages/adt-services`, `packages/adt-server`, and
  `packages/adt-tui` as evidence inputs only.
- The generated output is additive and read-only; runtime behavior is unchanged.
- Rollback removes the generated artifact, page, generator wiring, and navigation
  links without affecting object operations.
