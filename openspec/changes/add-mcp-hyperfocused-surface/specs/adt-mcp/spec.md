## ADDED Requirements

### Requirement: Hyperfocused surface is explicit opt-in

The MCP server SHALL support a `hyperfocused` tool surface selected only by explicit server option or `MCP_TOOL_SURFACE`/`--tool-surface` configuration. The absent/default surface SHALL remain `facade`; `full` and `both` SHALL retain their existing meanings. Invalid surface values SHALL continue to fail configuration.

#### Scenario: Default remains facade

- **WHEN** no tool-surface option or environment value is configured
- **THEN** the server resolves the canonical `facade` surface
- **AND** hyperfocused `sap` is not registered as a replacement default

#### Scenario: Explicit hyperfocused registration

- **WHEN** the server is configured with tool surface `hyperfocused`
- **THEN** `tools/list` exposes exactly one public tool named `sap`
- **AND** neither canonical facade tool names nor fine-grained tool names are exposed

### Requirement: Universal action enum exactly covers canonical facade actions

The hyperfocused `sap` input SHALL require one fully qualified action enum member of the form `<canonical-facade-operation>.<action>`. The enum SHALL mechanically cover exactly the implemented canonical facade action matrix with no duplicates, missing entries, extra entries, or fine-grained-only identities. The enum SHALL NOT be weakened to a free-form string.

#### Scenario: Canonical matrix is complete

- **WHEN** the hyperfocused schema is inspected or generated
- **THEN** every implemented canonical facade operation/action pair appears exactly once as a fully qualified enum entry
- **AND** no other fully qualified action appears

#### Scenario: Unknown fully qualified action fails before I/O

- **WHEN** a caller invokes `sap` with an action outside the enum
- **THEN** the invocation is rejected by schema or dispatch validation before client acquisition or SAP I/O

### Requirement: Runtime validation remains typed and canonical

The hyperfocused discovery schema MAY be compact and less instructive about action-specific fields in order to reduce discovery cost. Runtime dispatch SHALL validate input through the exact canonical facade input schema before write-safety evaluation and SHALL apply exact action-specific facade validation before any client or SAP I/O. Dispatch SHALL reuse existing facade implementations without duplicating business logic.

#### Scenario: Invalid action-specific input fails before I/O

- **WHEN** a syntactically valid fully qualified action is supplied with missing or invalid action-specific fields
- **THEN** the corresponding canonical facade validation error is returned before client acquisition or SAP I/O

#### Scenario: Canonical rejection precedes write safety

- **WHEN** loose universal input contains a field rejected or stripped by the corresponding canonical facade schema
- **THEN** canonical schema semantics apply before write-safety evaluation, audit evidence, or policy input projection

#### Scenario: Representative canonical dispatch is reused

- **WHEN** a representative read action, write action, or session-control action is invoked through `sap`
- **THEN** the server dispatches to the same canonical facade implementation as the corresponding facade operation with the unqualified action

### Requirement: Write-safety policy identity remains canonical

For hyperfocused invocations, write-safety evaluation, runtime classification, audit evidence, deny matching, and denial evidence SHALL use the underlying canonical facade operation and unqualified action. The universal tool name `sap` SHALL NOT become a write-safety policy operation identity. Read actions SHALL remain reads and write actions SHALL remain writes according to their canonical action classes.

#### Scenario: Universal write is denied with canonical evidence

- **WHEN** `sap` is invoked with `sap_write.delete_object` under the default read-only-safe posture
- **THEN** the invocation is denied as canonical operation `sap_write` action `delete_object`
- **AND** denial/audit evidence does not report a new operation named `sap`

#### Scenario: Universal read remains a read

- **WHEN** `sap` is invoked with `sap_read.source`
- **THEN** runtime classification derives from canonical operation `sap_read` action `source`
- **AND** the action is not treated as a write merely because the universal tool is mixed

#### Scenario: Session-control carveout is preserved

- **WHEN** `sap` is invoked with `sap_admin.connect` or `sap_admin.disconnect`
- **THEN** the exact existing transport-control carveout and audit behavior for canonical `sap_admin` actions applies
- **AND** explicit deny enforcement remains authoritative for those actions

### Requirement: Canonical denyActions validate and project in hyperfocused mode

In hyperfocused mode, `denyActions` SHALL use canonical facade operation identities. Static `tools/list` projection SHALL remove matching fully qualified enum entries for exact and prefix action rules and SHALL omit `sap` when every advertised action is denied. Fine-grained-only identities SHALL be invalid. Direct-call enforcement SHALL remain authoritative even when discovery is stale.

#### Scenario: Canonical exact deny prunes one universal entry

- **WHEN** policy contains `sap_write.delete_object` in hyperfocused mode
- **THEN** advertised `sap` omits the fully qualified `sap_write.delete_object` enum entry
- **AND** unrelated entries remain advertised in deterministic order

#### Scenario: Canonical prefix deny prunes matching entries

- **WHEN** policy contains `sap_admin.gcts_*` in hyperfocused mode
- **THEN** advertised `sap` omits every fully qualified `sap_admin` action beginning with `gcts_`
- **AND** non-matching canonical entries remain advertised

#### Scenario: Hidden direct action is still enforcement-denied

- **WHEN** a canonical deny rule hides a hyperfocused enum entry
- **AND** the caller directly invokes that fully qualified action
- **THEN** write safety evaluates the canonical identity and returns `WRITE_SAFETY_ACTION_DENIED`

#### Scenario: Fine-grained-only deny identity is invalid

- **WHEN** hyperfocused mode is configured with a `denyActions` rule for a catalogued fine-grained-only operation
- **THEN** production configuration validation fails fast because the active surface cannot serve that identity

### Requirement: Hyperfocused destination composition fails closed in this slice

Hyperfocused mode SHALL NOT silently compose with destination/scoped execution while exact scoped semantics are undefined. Production server construction SHALL reject the combination with a clear configuration error before serving requests, unless complete destination/scoped support is implemented.

#### Scenario: Destination registry combination is rejected

- **WHEN** `hyperfocused` is combined with destination/scoped execution configuration in this implementation slice
- **THEN** server construction fails fast with a truthful unsupported-composition error
- **AND** no partial discovery or dispatch semantics are exposed

### Requirement: Hyperfocused documentation is truthful about tradeoffs and boundaries

Operator documentation SHALL state that hyperfocused is explicit opt-in, facade remains default, runtime validation remains typed, discovery schema guidance is intentionally compact/less instructive, and destination/scoped execution is unsupported in this slice if that boundary is chosen. Documentation SHALL NOT claim live SAP/BTP validation or an unmeasured fixed token reduction. Benchmark evidence SHALL be generated through the repository's existing generator/freshness path.

#### Scenario: Operator reads surface documentation

- **WHEN** an operator reads MCP surface or HTTP deployment documentation
- **THEN** the documentation accurately describes opt-in behavior, compact-schema tradeoff, canonical write-safety identity, deny behavior, destination boundary, and measured benchmark provenance
