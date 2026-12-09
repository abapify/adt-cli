# Design: Align gCTS Commit Target Validation

## Context

Fine-grained MCP `gcts_commit` and typed facade `sap_admin/gcts_commit` both delegate to `executeGctsCommit`. The facade additionally applies strict action-schema validation and already rejects `corrnr` together with `devc` as well as explicitly empty selectors. Before this change, direct shared-operation callers and the fine-grained tool could pass both fields because the fine-grained compatibility schema does not encode the cross-field rule. The CLI had the same conflict gap. In both paths a truthy `corrnr` won and `devc` was silently ignored. Fine-grained MCP also had an internally inconsistent empty-selector edge: empty `corrnr` fell back while explicitly empty `devc` was treated as a package name.

## Decisions

### Presence-based conflict and non-empty validation at each surface boundary

The conflict predicate is `corrnr !== undefined && devc !== undefined` in both MCP and CLI execution input. This makes presence, not truthiness, the validation contract: an explicitly empty string still counts as supplied. JSON MCP callers cannot meaningfully supply `undefined`; absent properties remain absent.

After the conflict check, a supplied selector must be non-empty. Empty strings are not valid transport numbers or ABAP package names, the strict facade already rejects them through `.min(1)`, and the pre-change surfaces disagreed with each other. Rejecting them before client execution is validation hardening for invalid input, not a change to valid-input commit semantics. Whitespace-only and other non-empty compatibility behavior is deliberately not tightened in this slice.

### MCP enforcement inside the shared operation

`executeGctsCommit` validates the conflict and explicitly empty selectors before `resolveClient(ctx,args,extra)`. This ordering is required because direct operation callers bypass tool registration and facade validation. It also guarantees no client resolution, destination lease resolution, network access, or SAP I/O for invalid target input that reaches the operation.

The strict `sap_admin` facade schema remains unchanged. It may reject conflicting input before the shared operation. That earlier rejection is compatible because both layers implement the same invalid-input contract.

### CLI enforcement before client creation

`adt gcts commit` validates the conflict and explicitly empty selectors before `getGctsClient(ctx)`. This keeps rejection local and pre-network. The error wording uses CLI flag names (`--corrnr`/`--devc`) while the ordering and rejection contract match MCP.

### No new shared package dependency

The invariant is intentionally duplicated as a small boundary-validation check in the MCP operation and CLI command. Creating or extending a shared package solely for this rule would add a heavyweight dependency edge across transport adapters without meaningful reuse. The semantic contract is documented and tested across surfaces; endpoint execution remains in the existing typed contract layer.

### Exact valid-input preservation

For valid input the implementation does not reorder or alter any existing statement after validation. A non-empty `corrnr` produces exactly one `TRANSPORT` object and default message `Transport <corrnr>`. Otherwise a non-empty `devc` produces uppercase `FULL_PACKAGE` and default message `Export package <uppercase package>`. Otherwise uppercase `rid` is the package fallback. Explicit message, optional truthy description, and `autoPush: 'true'` behavior remain unchanged.

### Write-safety defense-in-depth boundary

Write-safety remains an independent outer layer. It may deny a mutation before surface validation, and its inventory/projection tests may intentionally evaluate conflicting or malformed input to prove policy-evidence behavior. Those tests are not surface acceptance evidence and must not be removed merely because surface validation now rejects the same input earlier. This change does not alter write-safety identity binding, input evidence projection, audit redaction, destination admission, scope classification, or scoped execution order.

### Evidence boundary

Regression evidence is direct unit coverage with in-memory fake clients plus existing mock-backed parity coverage. The parity harness proves cross-surface invalid-input rejection only against in-process mock infrastructure. No live SAP validation is claimed.

## Alternatives considered

- Encoding the mutual exclusion only in the fine-grained Zod schema: rejected because direct `executeGctsCommit` callers can bypass tool schema parsing.
- Relying only on facade validation: rejected because it leaves fine-grained and direct operation callers able to silently discard `devc`.
- Sharing a helper through a common package: rejected as disproportionate layering for a two-line invariant and unnecessary coupling between separate transport adapters.
- Treating an explicitly empty selector as absent: rejected because empty strings are invalid transport/package identifiers, the strict facade already rejects them, and silent fallback would preserve the same class of ambiguity this change removes.
- Tightening whitespace-only or other non-empty selector semantics: rejected because that is unrelated compatibility hardening outside this slice.
