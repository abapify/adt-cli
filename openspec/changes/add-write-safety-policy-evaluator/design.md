## Decision

Implement the evaluator as pure TypeScript data plus functions in `packages/adt-services/src/write-safety/`, exported beside the inventory. It has no dependency on CLI, MCP, REST, TUI, SAP connections, filesystem state, or process state.

### Policy semantics

`WriteSafetyPolicy` is versioned as `write-safety-policy/v1`. All controls are optional so callers can compose partial configuration, and evaluation always merges them over these defaults:

- `readOnly: true` — a hard kill switch for every inventoried mutating operation.
- `allowWrites: false` — the general non-read mutation opt-in. Granular risk controls never bypass this opt-in.
- `allowActivation: false`, `allowTransportMutation: false`, `allowDestructiveDelete: false`, and `allowExternalSideEffects: false` — independent additional gates for those risk classes.
- object, package, and transport allow/deny lists empty — no additional scope restriction by default.
- `unknownOperations: 'deny-unless-read-shaped'` — fail closed for unknown mutating, ambiguous, or dynamic-shaped operations while allowing only operations with positive read-shaped names such as `get`, `list`, `read`, `show`, `query`, `search`, `describe`, `status`, `inspect`, `find`, `grep`, `lookup`, `discovery`, `info`, or `metadata` and no mutating/dynamic-shaped token. Mutating/dynamic tokens take precedence over read tokens, so an unknown `execute_query`-style operation is not downgraded merely because it contains `query`. A stricter `'deny'` mode denies every unknown operation, including read-shaped ones. No unsafe "allow all unknown" mode exists.

Read decisions are not subject to write-only scope gates. This matters because the inventory intentionally contains only sparse read controls and must not accidentally block normal reads.

### Lookup and input-dependent behavior

Inventory lookup is exact on `(surface, operation, action)`. An actionless binding does not match a requested action, and an action-specific binding does not match merely because the operation name matches. Mixed-action operations such as `gcts_config` therefore require the caller to supply the canonical action when one exists.

The inventory's `inputDependent` text is evidence, not executable policy. The evaluator contains a small data-driven rule table keyed by stable inventory entry IDs and guarded by inventory metadata:

- `sap.repository.object.write` adds effective `activation` risk only when boolean input `activate` is `true` and the entry advertises conditional activation risk.
- `sap.repository.checkin` replaces primary `activation` risk with `write` when boolean input `activate` is explicitly `false`.
- `sap.repository.checkin` is treated as non-mutating/read-shaped when boolean input `dryRun` is `true`.
- first-party CLI `export`/`deploy` bindings carry additional `destructive_delete` risk because their pre-deploy package-reassignment implementation can delete an existing object before recreating it. That surface-specific capability is conservative policy evidence even though whether a particular object is deleted depends on SAP state; dry-run suppression still wins because the implementation skips pre-deploy mutation in dry-run mode.

No attempt is made to parse arbitrary prose or infer arbitrary REST methods. Generic REST/plugin escape hatches remain high-risk/input-dependent inventory entries.

### Scope restrictions

Object types and transport identifiers are exact matches after Unicode-insensitive ASCII uppercasing/trimming suitable for SAP identifiers. Package patterns are exact matches or a single trailing `*` prefix wildcard after the same normalization (for example `Z*` or `/NS/APP*`). Multiple wildcards, interior wildcards, leading wildcards, empty patterns, and a bare `*` are invalid policy input. No regular-expression execution exists.

Within each dimension deny is evaluated before allow, so a value matched by both lists is denied. Allow lists are positive scope restrictions: when an allow list is configured for a relevant mutating operation but the invocation lacks the context needed to evaluate it, evaluation fails closed. Restrictions are skipped only for inventory entries whose relevance is explicitly `none`; sparse read decisions bypass these write-scope gates entirely.

### Decision pipeline

Evaluation is a short ordered pipeline of data-driven checks rather than transport-specific branching:

1. validate runtime policy shape and version;
2. find the exact inventory entry and surface binding;
3. apply unknown-operation policy when no entry matches;
4. derive effective risk classes from the entry and input-dependent rules;
5. allow non-mutating/read outcomes before write gates;
6. apply read-only mode, explicit deny scopes, general write opt-in, granular risk gates, and positive allow-scope requirements;
7. return a stable structured decision.

The decision contains `decision`, `reasonCode`, `reason`, optional `matchedEntry`/`matchedBinding`, `effectiveRiskClasses`, `unknownOperation`, `inputDependent`, and `mutationSuppressed`. Reason codes are part of the public contract and remain stable for machine consumers.

## Risks / Trade-offs

- Positive read-shaped lexical classification is deliberately conservative but not proof of behavior. High-assurance server deployments can select `unknownOperations: 'deny'` once their operation surface is fully inventoried.
- The evaluator cannot authenticate the operator, prove SAP authorizations, or enforce anything. Enforcement wiring is a later slice.
- Invocation adapters must supply canonical action names and object/package/transport context when surfaces know them. Missing context for a configured allow or deny restriction fails closed rather than silently widening or bypassing policy.
- Input-dependent rules are intentionally limited to current inventoried boolean flags. Adding future input semantics requires an inventory/spec update rather than hidden string parsing.
