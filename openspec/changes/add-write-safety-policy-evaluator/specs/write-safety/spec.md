## ADDED Requirements

### Requirement: Shared versioned write-policy contract

The system SHALL provide a versioned machine-readable write-safety policy contract in the shared service layer. The contract SHALL define explicit defaults for read-only mode, general write opt-in, activation control, transport-mutation control, destructive-delete control, external-side-effects control, object/package/transport scope restrictions, and unknown-operation behavior.

#### Scenario: Default posture is safe

- **WHEN** a consumer evaluates an inventoried mutating operation with the default policy
- **THEN** the decision denies the mutation while normal read operations remain allowed

#### Scenario: Runtime posture is opt-in

- **WHEN** a policy enables writes
- **THEN** read-only mode and every applicable granular risk control still have to permit the operation before it is allowed

#### Scenario: Invalid policy input is loud

- **WHEN** a policy uses an unsupported schema version or malformed package wildcard
- **THEN** evaluation rejects the policy rather than silently widening or narrowing access

### Requirement: Pure transport-neutral evaluation

The system SHALL provide a pure evaluation function that accepts a policy plus a transport-neutral operation invocation descriptor and returns a structured machine-readable decision.

#### Scenario: Decision shape is stable

- **WHEN** an invocation is evaluated
- **THEN** the result contains allow/deny effect, stable reason code, human-readable reason, matched inventory entry and binding when present, effective risk classes, input-dependent status, mutation-suppressed status, and unknown-operation status

#### Scenario: Shared layer remains transport-neutral

- **WHEN** CLI, MCP, REST, SDK, or TUI enforcement code consumes the evaluator
- **THEN** all consume the same service-layer artifact without depending on one another

#### Scenario: No enforcement side effect occurs

- **WHEN** the evaluator is invoked
- **THEN** it performs no SAP request, filesystem write, process mutation, authentication decision, or transport runtime dispatch

### Requirement: Exact inventory lookup and input-dependent risks

The evaluator SHALL use exact `(surface, operation, action)` inventory bindings. It SHALL apply inventory-documented input-dependent behavior for source-write activation, checkin activation, and checkin dry-run through explicit machine-readable evaluator rules rather than prose parsing.

#### Scenario: Mixed action uses exact binding

- **WHEN** a mixed-action operation such as `gcts_config` is evaluated
- **THEN** the evaluator uses the entry bound to the exact action and does not treat actionless or different-action bindings as matches

#### Scenario: Source write activation input adds activation risk

- **WHEN** an inventoried source write is evaluated with boolean input `activate=true`
- **THEN** effective risk classes include both `write` and `activation`

#### Scenario: Checkin activation input changes effective risk

- **WHEN** checkin is evaluated with boolean input `activate=false` and without dry-run
- **THEN** effective risks describe a write without activation

#### Scenario: Checkin dry run is not a SAP mutation

- **WHEN** checkin is evaluated with boolean input `dryRun=true`
- **THEN** the decision treats the invocation as non-mutating, marks mutation as suppressed by input, and does not deny it merely because writes are disabled

#### Scenario: Export/deploy deletion capability is gated

- **WHEN** the first-party `export` or `deploy` CLI operation is evaluated without dry-run suppression
- **THEN** effective risk classes include `destructive_delete` because pre-deploy package reassignment can delete an existing SAP object, and the destructive-delete control must permit the operation

- **WHEN** the same operation is evaluated with boolean input `dryRun=true`
- **THEN** mutation suppression still treats the invocation as non-mutating and does not require destructive-delete permission

### Requirement: Deterministic scope restrictions

The evaluator SHALL support exact case-normalized object-type allow/deny lists, exact case-normalized transport allow/deny lists, and package allow/deny patterns limited to exact values or one trailing `*` prefix wildcard. Deny matches SHALL take precedence over allow matches in every dimension.

#### Scenario: Package prefix wildcard matches deterministically

- **WHEN** package pattern `Z*` is configured
- **THEN** packages `Z` and `ZAPP` match in a case-normalized way, while `AZAPP` does not match

#### Scenario: Deny beats allow

- **WHEN** the same object type, package, or transport matches both allow and deny configuration
- **THEN** the decision is deny

#### Scenario: Missing positive-scope context fails closed

- **WHEN** an allow-list is configured for a relevant mutating operation but the invocation lacks the object, package, or transport context needed to evaluate it
- **THEN** the decision is deny with a stable missing-context reason code

#### Scenario: Missing deny-scope context fails closed

- **WHEN** a deny-list is configured for a relevant mutating operation but the invocation lacks the object, package, or transport context needed to evaluate it
- **THEN** the decision is deny with a stable missing-context reason code rather than bypassing the restriction

### Requirement: Unknown operations fail closed safely

The default unknown-operation mode SHALL deny unknown mutating-shaped, ambiguous, or dynamic-shaped operations while permitting only positive read-shaped operation names. A stricter mode SHALL be available to deny every unknown operation. The evaluator SHALL NOT provide an unrestricted allow-unknown mode.

#### Scenario: Unknown mutation-shaped operation is denied

- **WHEN** an uninventoryed operation whose name indicates creation, mutation, deletion, execution, or dynamic invocation is evaluated
- **THEN** the default decision is deny and marks the operation as unknown

#### Scenario: Unknown positive read-shaped operation is not blocked by sparse read inventory

- **WHEN** an uninventoryed operation with a positive read-shaped name such as `get`, `list`, `read`, `show`, `query`, `search`, `describe`, `status`, or `inspect` is evaluated
- **THEN** the default decision may allow it as read-shaped while still marking it unknown

#### Scenario: Strict server mode denies all unknown operations

- **WHEN** unknown-operation behavior is configured as strict deny
- **THEN** every uninventoryed operation is denied, including positive read-shaped names

### Requirement: Evaluation boundaries are explicit

The evaluator SHALL document and expose through its contract that it does not authenticate operator identity, does not prove SAP permissions, does not enforce decisions until wired by a caller, and cannot fully classify arbitrary dynamic REST or plugin behavior beyond inventory metadata.

#### Scenario: Dynamic escape hatch remains high risk

- **WHEN** a generic authenticated REST or interactive navigation operation is evaluated
- **THEN** the decision preserves its inventoried external/input-dependent risk rather than downgrading it from URL or method prose
