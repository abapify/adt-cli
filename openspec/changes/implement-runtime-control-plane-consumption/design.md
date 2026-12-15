## Context

This implementation change references, rather than restates, the approved
architecture in `openspec/changes/design-hosted-operator-control-plane/` and
the merged phase 1 contract implementation in
`openspec/changes/implement-offline-control-plane-contracts/`. Phase 1 already
owns strict schemas/types, canonical serialization, externally anchored
Ed25519 verification, deployment targeting, temporal/offline-window contract
validation, monotonic generation validation, rollback-pin validation, payload
validation, and truthful offline validation reports.

The runtime implementation lives in `packages/adt-services` because authority
composition is transport-agnostic. `packages/adt-mcp` receives only thin
adapter wiring at existing write-safety and discovery-projection seams. No new
publishable package is justified.

## Decisions

### 1. Runtime consumers accept validated artifacts, not embedded trust

Runtime activation accepts unknown candidate artifacts but always runs the
phase 1 strict validator fail-closed before activation. Trust anchors,
deployment identity, implementation ceiling maxima, unsupported dimensions,
rollback pins, and synchronization evidence are external inputs. A bundle-
carried key or key identifier is never trusted. Runtime state is in-memory and
process-local; no enrollment server, network synchronization, cache file, or
shared distributed state exists in this phase.

### 2. Activation replacement is synchronous and atomic

Candidate validation and state replacement are synchronous within one runtime
call. State is replaced only after every validation gate succeeds. Rejected
candidates are recorded as rejection evidence in memory but never mutate the
current bundle or highest-observed chain state. A valid activated bundle is
retained as chain evidence after expiry, but expiry or offline-window
exhaustion removes its authority and safe baseline applies instead of stale
privilege.

### 3. Time is an explicit dependency

The runtime accepts an injectable clock returning ISO-8601 instants. Bundle
expiry, bundle offline windows, assignment validity, and assignment offline
windows are evaluated from that clock plus explicit synchronization evidence.
Core logic has no hidden wall-clock-only behavior. Because this phase has no
enrollment/network synchronization, missing synchronization evidence is not
treated as fresh evidence for role-dependent privilege. Strict v1 has no
separate sync-evidence refresh mutation: fresh evidence enters only by
revalidating and reactivating the same immutable generation or a newer valid
bundle through the normal atomic activation path.

### 4. Authorization snapshots are immutable and evidence-bound

A snapshot binds a canonical structured principal tuple, trusted principal
evidence metadata/fingerprint, matched role assignments and their generations,
bundle generation/digest, policy generations, synchronization evidence, and
runtime deployment context. Snapshots are deeply frozen after construction.
They never read principal, group, agent, or role identity from tool arguments.
The only way to obtain person/service/group-dependent role evaluation is a
transport-owned trusted principal evidence resolver. CLI/stdio/local execution
without such evidence uses the explicit anonymous credential bucket and cannot
gain role-dependent privilege.

Immutability does not mean expired privilege remains usable. Invocation-time
evaluation re-checks assignment expiry and offline windows against the
injected clock while keeping the snapshot's generation/evidence binding fixed.
All control-plane checks belonging to one invocation bind the same snapshot,
including checks separated by awaited write-safety admission; a concurrent
bundle replacement can therefore cause a new invocation to use newer authority,
but cannot mix generations inside one invocation. Snapshot binding does not
freeze time: direct post-admission and effective pre-dispatch checks evaluate
expiry/offline windows at the injected clock time when that check runs.

### 5. Authority composition reuses write safety instead of replacing it

The control-plane evaluator consumes the local write-safety/scope enforcement
outcome supplied by the existing enforcement path. It never reimplements or
bypasses write-safety unknown-operation semantics, exact inventory matching,
explicit deny rules, scoped execution, destination admission, audit behavior,
or SAP authorization. Control-plane evaluation is an additional narrowing
layer:

- local denial remains denial;
- exact inventory mutation-risk operations require positive current matching
  role evidence when bundle authority is valid;
- documented input-dependent inventory effects shape invocation risk before
  that requirement (for example, a check-in dry run is read-shaped rather than
  a suppressed mutation requiring activation privilege);
- tools/list projection uses only canonical input fixed by the action itself
  for input-effect evaluation and the local write-safety probe;
  caller-controlled input and caller-overridable defaults are never invented
  merely to classify risk or keep an entry visible;
- a local denial caused only by missing invocation-only object, package, or
  transport context is inconclusive for tools/list because the list has no
  caller arguments; discovery defers only those context-dependent scope checks
  while preserving argument-independent write/risk denials, and exact direct
  invocation still evaluates the real arguments authoritatively;
- exact read operations do not require positive role evidence by default;
- explicit role denies and exact scope constraints narrow further;
- unknown or ambiguous operations receive no control-plane allow and remain
  governed by existing write-safety behavior when bundle authority is valid;
- without currently valid bundle authority, only the deterministic safe
  baseline can remain available.

Positive role evidence requires exact operation/action identity. Exact object,
package, transport, destination, deployment-class, environment-class, and
risk-class constraints are evaluated literally; missing context required by a
positive constraint fails closed. Destination constraint evidence is trusted
only when the destination/scope layer has validated the exact destination key
before dispatch; outside that composition a caller-supplied destination field
is invocation input, not positive trusted destination evidence. An assignment
is revoked once the current `identityRoleScopes` payload generation is greater
than or equal to its `revocationGeneration`; phase 1 already rejects a
revocation generation lower than the assignment generation.

Multi-target operations are evaluated conjunctively for every exact target
rather than reduced to one misleading singular target. For correlated SAP
mutations, caller-supplied transport input is only requested-transport
evidence: the runtime composes with the existing effective-correlation
write-safety request seam and re-evaluates control-plane authority with the
`corrNr` actually carried before mutation dispatch. This is additional
narrowing enforcement, not a replacement for the existing write-safety
effective-transport check.

### 6. Safe baseline is a narrowing exact-inventory floor

The built-in safe baseline is independent of bundle validity and contains only
operations that both the existing local/runtime policy allows and exact
inventory either classifies as `read` or binds as the MCP transport-control
session lifecycle required to establish/release read sessions. While bundle
authority is valid, signed overlay material can only remove entries from that
floor; it can never add operations. Once bundle authority is unavailable or
expired, runtime fallback uses the built-in floor rather than stale overlay
privilege or restrictions. No path can add writes, unknown operations,
uninventoryed operations, or operations denied locally.

### 7. Dynamic pruning is policy-driven discovery reduction only

Dynamic pruning starts from entries already served by static surface selection,
destination/class projection, and static write-safety deny-action projection.
It can only remove entries or action enum values; it never adds tools, actions,
schemas, handlers, or static surface entries and never mutates registered
handlers.

Pruning rule semantics for strict v1 are deliberately explicit:

- `hide_when_scope_evidence_missing` hides the exact operation/action when
  current positive scope evidence required for authority is missing, expired,
  revoked, unverifiable, or safe baseline denies the operation;
- `hide_when_role_denied` hides the exact operation/action when an explicit
  role-scope deny applies;
- `show_when_statically_served` performs no dynamic hiding for that exact
  operation/action. This does not authorize direct calls and cannot broaden
  the statically served surface.

Operations not named by a pruning rule are not dynamically hidden by that
rule; existing static visibility remains the maximum. Independently of named
rules, the projection never presents an entry already denied by the supplied
local enforcement outcome, nor privileged entries for which expired or
unavailable bundle authority already produces safe-baseline denial. Rules
apply only when the validated pruning payload's surface applicability contains
the canonical runtime surface. Direct invocation remains authoritative
independently of visibility.

A tools/list projection has no invocation destination argument. In validated
destination mode, destination-scoped visibility is evaluated existentially
across the trusted destination keys already granted to the request: an entry
is visible when at least one granted key supplies the required positive scope
evidence. This only avoids useless hiding; direct invocation still
re-evaluates the exact destination and remains denied without it.

### 8. Cache keys use canonical tuples and identity-bound fingerprints

Effective-role fingerprints are SHA-256 digests of canonical JSON-compatible
structured tuples. They include canonical principal identity, current matched
assignment identity/generation/role/scope-digest tuples, bundle generation,
and policy generations. Discovery cache fingerprints use the strict v1 canonical input
tuple: runtime surface, static policy digest, validated bundle generation,
canonical principal identity, effective-role fingerprint, role assignment
generation evidence, closed typed destination/scope state, environment class,
and pruning contract version. Destination/scope state has fixed non-secret
fields and deterministic UTF-16 ordering. The validated arrays are normalized
and captured once before fingerprinting and visibility evaluation, so a
caller-retained mutable input alias cannot make those two views diverge after
projection construction. Raw display names, mutable identity fields, ambiguous
string concatenation, arbitrary extension keys, and transient quota exhaustion
are never cache inputs.

### 9. Rollback rehearsal is non-mutating and truthful

Rollback rehearsal clones runtime chain state in memory, validates a mock
candidate through the same fail-closed activation path, and reports whether
activation would occur plus the underlying pass/fail/unenforced validation
report. It never mutates the rehearsed runtime, never directly reactivates a
superseded generation, and never resurrects expired last-known-good privilege.
Resurrection reporting is tied to a validated rollback-pinned candidate; an
ordinary valid activation does not report resurrection merely because unrelated
operator-supplied rollback evidence named expired material. Mock evidence
remains mock evidence.

### 10. MCP integration is optional and thin

MCP integration is limited to:

1. resolving transport-owned trusted principal evidence through an explicit
   embedder hook that receives transport context but not tool arguments;
2. invoking control-plane authority evaluation after existing destination /
   scope / write-safety admission has passed;
3. applying dynamic discovery reduction after existing static and destination
   projections;
4. returning bounded denial metadata without echoing object names, packages,
   transports, source, URLs, credentials, or arbitrary input.

No parallel write-policy engine, quota engine, audit collector, enrollment
client, or SAP authorization claim is introduced. Mock bundle helpers used by
cross-package regression tests live behind the explicit
`@abapify/adt-services/testing` subpath instead of the production root API.

## Non-goals for this slice

- no enrollment serving, network synchronization, hosted control-plane API, or
  operator UI;
- no distributed/global quota accounting or central audit collection/export;
- no SAP/BTP/XSUAA principal-propagation validation or live SAP evidence;
- no production operations, HA/DR, key custody/HSM/KMS, or compliance claims;
- no persistent activation cache or cross-process revocation propagation.
