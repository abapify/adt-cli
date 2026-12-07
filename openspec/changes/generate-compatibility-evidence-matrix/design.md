## Context

The repository already contains several partial evidence systems. ADK registers
object constructors and endpoints; CLI and MCP expose a mixture of typed object
operations and generic URI/source tools; AFF coverage measures file-format
round-trips; the write-safety inventory enumerates mutation surfaces; the TUI
has typed pages plus a generic object fallback; and the REST server exposes a
small read-only operational OpenAPI surface. These facts are not interchangeable.

The write-safety inventory's aggregate `objectTypes` fields are especially
unsafe as direct proof because one inventory entry can union multiple surface
bindings and helper implementations. AFF round-trip evidence is also not ADT
CRUD evidence. The design therefore treats both as bounded supporting evidence
only.

## Goals / Non-Goals

**Goals:**

- Publish deterministic compatibility facts with explicit evidence boundaries.
- Make stale generated output fail `docs-gen:docs:check`.
- Reuse the AFF coverage machinery where practical without turning it into an
  ADT reachability claim.
- Prefer conservative `unknown`, `unsupported`, or `source-backed-only` states
  whenever exact support cannot be proven from code or tests.

**Non-Goals:**

- No live SAP validation or claims.
- No expansion of object lifecycle features.
- No inference of exact per-surface support from aggregate write-safety object
  type lists.
- No claim that generic fallback is typed UX or that AFF support implies ADT
  CRUD reachability.

## Decisions

### 1. Model support and evidence separately

Each object row reports lifecycle operations (`read`, `write`, `create`,
`delete`, `activate`) per surface (`cli`, `mcp`, `sdk`, `rest`, `tui`). Support
is one of:

- `native` — an object-type-specific operation implementation exists.
- `generic-fallback` — a type-agnostic operation can address the object, but
  without typed UX or object-specific semantics.
- `source-backed-only` — source structure suggests capability, but the exact
  operation is not proven as native support or lacks direct behavioral evidence.
- `unsupported` — no applicable implementation path is exposed.
- `unknown` — evidence cannot establish either support or absence.

Evidence is reported independently as `none`, `source`, `fixture`, `mock`, or
`live`. `live` is always false/absent in this slice. Fixture AFF evidence is
attached only to the AFF/file-format section and never upgrades ADT lifecycle
support.

### 2. Generate from evidence inputs, not hand-maintained rows

The docs generator collects:

- ADK registrations by parsing `registerObjectType` call sites and model class
  shape through the TypeScript AST; registrations expose registration and
  endpoint facts, not automatic full CRUD support.
- CLI native operations from concrete command modules, including the shared CRUD
  builder and explicit SRVB/function-module implementations; generic `get` and
  `source` commands are marked fallback only.
- MCP native operations from `CREATE_OBJECT_TYPES`, typed delete operations, and
  object-specific tools; `get_object`, `get_source`, `update_source`, and
  `activate_object` are generic fallback only.
- REST operations from the owned OpenAPI operation ids. Object metadata/source
  reads are generic read fallback; REST create/write/delete/activate remains
  unsupported because no such operations exist.
- TUI support from typed routes and endpoint recognition. Typed pages are native
  read-only UX; recognized non-routed objects are generic read fallback.
- AFF rows by invoking the existing `aff-coverage.ts --json` machinery and
  embedding its round-trip evidence as file-format evidence only.

The row universe is the union of uppercase ADK registered types and uppercase
official AFF directory types. Rows retain `adtTypes` and `affTypes` separately
so aliases and type families are explicit.

### 3. Machine-readable capability metadata closes extraction gaps

A small explicit metadata module in `tools/docs-gen` records non-obvious typed
CLI/MCP mappings and the evidence files/symbols behind them. Regression tests
assert the metadata stays aligned with concrete source markers. This is more
defensible than regex-only guesses and avoids treating generic tools as native
coverage.

### 4. Freshness is content-sensitive

`docs-gen` owns both the Markdown page and static JSON artifact. The check mode
compares complete generated content, and the JSON carries a SHA-256 digest over
canonical semantic content (excluding volatile generation timestamps). This is
stronger than a file-exists or length-only check.

## Risks / Trade-offs

- **Heuristic extraction may miss support** → Accepted; missed support is
  conservative (`unknown`/`unsupported`) and can be promoted later with explicit
  metadata plus tests.
- **AFF coverage execution cost** → Reused rather than duplicated; the generated
  matrix records the AFF submodule pin where available and its evidence boundary.
- **Large matrix page** → The Markdown page uses compact symbols and links to
  the JSON for complete evidence detail.
