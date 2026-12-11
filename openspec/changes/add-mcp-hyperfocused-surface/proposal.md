# Add explicit hyperfocused MCP surface

## Why

The canonical facade reduces tool count but still advertises eight tools and several large action-specific schemas. Low-context agents need a smaller discovery payload without sacrificing typed runtime validation, canonical write-safety policy identity, or existing facade/full/both semantics.

## What Changes

- Add `hyperfocused` as an explicit opt-in MCP tool surface. `facade` remains the absent/default surface; `full` and `both` remain unchanged.
- Register exactly one public MCP tool named `sap` in hyperfocused mode. Its input requires a fully qualified action enum such as `sap_read.source`; the enum mechanically covers every implemented canonical facade operation/action pair exactly once.
- Keep the discovery schema intentionally compact and less instructive for action-specific fields, while runtime dispatch validates action-specific input through the same canonical facade validation path before client or SAP I/O.
- Dispatch by canonicalizing the fully qualified action to the underlying facade operation and unqualified facade action, then invoking the existing facade operation implementations.
- Preserve write-safety enforcement and audit identity as the canonical facade operation/action. `sap` is not a policy operation identity.
- Extend static `denyActions` discovery projection so exact and prefix canonical facade rules prune fully qualified enum entries, and omit `sap` if every advertised entry is denied.
- Fail fast when hyperfocused mode is composed with destination/scoped execution in this slice rather than inventing incomplete scoped semantics.
- Document the explicit opt-in, compact-schema tradeoff, write-safety identity, destination/scoped boundary, and the explicit no-CLI boundary. No CLI command is added because this is an MCP surface-composition feature.
- Regenerate benchmark/tools-list evidence through the existing generator and report only measured comparison values.

## Impact

- Affected specs: `adt-mcp`
- Affected code: `packages/adt-mcp`
- Affected docs: MCP HTTP/deployment/security/comparison docs and generated benchmark artifacts where surface behavior is described
- No live SAP/BTP validation is performed or claimed.
- Explicit non-goals: changing facade/full/both semantics, redesigning facade actions, dynamic per-request schema pruning, general CLI parity, destination/scoped hyperfocused execution, live SAP validation, and fine-grained-only operation multiplexing.
