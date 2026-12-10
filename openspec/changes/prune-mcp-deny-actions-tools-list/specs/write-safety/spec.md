## ADDED Requirements

### Requirement: MCP deny-action discovery projection is truthful and non-authoritative

MCP `tools/list` SHALL project statically resolved `denyActions` rules out of advertised schemas for registered tools. This projection SHALL NOT mutate registered handlers, runtime write-safety policy, direct-call schema semantics, destination authorization, scoped execution, one-shot grants, counters, safe-execute filtering, or frozen-source behavior. Direct calls SHALL continue to reach write-safety enforcement and return `WRITE_SAFETY_ACTION_DENIED` when a deny rule matches.

#### Scenario: Hidden facade action remains enforcement-denied on direct call

- **WHEN** static MCP policy contains `sap_write.delete_object`
- **AND** `delete_object` is omitted from the advertised `sap_write` action enum
- **THEN** a direct `sap_write` call with action `delete_object` is still evaluated by write safety
- **AND** the result is `WRITE_SAFETY_ACTION_DENIED`

#### Scenario: Hidden fine-grained operation remains enforcement-denied on direct call

- **WHEN** static MCP policy contains `update_source`
- **AND** the explicit full/both surface registers fine-grained `update_source`
- **THEN** `update_source` is omitted from `tools/list`
- **AND** a direct `update_source` call still returns `WRITE_SAFETY_ACTION_DENIED`

### Requirement: Operation-only rules omit matching registered tools

An operation-only deny rule SHALL omit the exactly named registered MCP tool from discovery. For a dynamic-action tool, the operation-only rule SHALL omit the whole tool because it denies every action form. Rules for operations absent from the served registry SHALL be projection no-ops only when such a rule reaches low-level custom composition; supported production startup/configuration validation remains fail-fast for catalogued operations unserved by the active surface.

#### Scenario: Fine-grained operation is hidden only where registered

- **WHEN** policy contains `update_source`
- **AND** the explicit full or both surface registers fine-grained `update_source`
- **THEN** `tools/list` omits `update_source`
- **AND** facade `sap_write` remains advertised unless its own exact identity is denied

#### Scenario: Dynamic tool operation-only rule hides the whole tool

- **WHEN** policy contains `sap_write`
- **THEN** `tools/list` omits the entire `sap_write` tool rather than advertising an empty or partially selected action enum

#### Scenario: Unserved operation does not affect low-level custom projection

- **WHEN** a low-level custom embedding outside supported production composition contains an exact rule for a catalogued operation that is not registered in its actual registry
- **THEN** `tools/list` projection completes deterministically
- **AND** registered unrelated tools are unchanged

### Requirement: Dynamic action enums are pruned exactly and generically

For a registered dynamic-action tool, exact action rules SHALL remove only the exact matching actions and action-prefix rules SHALL remove actions whose canonical names start with the configured prefix. If every advertised action is denied, the whole tool SHALL be omitted. Surviving actions SHALL preserve their original enum order. This mechanism SHALL apply generically to facade tools and `gcts_config` without operation-specific exceptions.

#### Scenario: Exact action pruning preserves sibling actions and order

- **WHEN** policy contains `sap_write.delete_object`
- **THEN** advertised `sap_write` does not include `delete_object`
- **AND** surviving actions appear in the same relative order as the registered schema
- **AND** fine-grained `delete_object` is not hidden by that facade-qualified rule

#### Scenario: Prefix pruning removes matching gCTS actions

- **WHEN** policy contains `sap_admin.gcts_*`
- **THEN** advertised `sap_admin` omits every canonical action beginning with `gcts_`
- **AND** non-gCTS actions remain advertised

#### Scenario: All denied actions omit the dynamic tool

- **WHEN** deny rules collectively match every action in a dynamic tool's advertised enum
- **THEN** that dynamic tool is omitted from `tools/list`

#### Scenario: gCTS config uses the generic mechanism

- **WHEN** policy contains `gcts_config.set`
- **THEN** only `set` is removed from the advertised `gcts_config` action enum
- **AND** surviving `gcts_config` actions retain their original order

### Requirement: Read and lifecycle actions are discovery-projected like writes

Explicit deny rules SHALL affect discovery for read-only and transport-control lifecycle actions as well as mutations. This discovery behavior SHALL NOT change the authoritative enforcement precedence already defined for those invocations.

#### Scenario: Read action is pruned

- **WHEN** policy contains `sap_read.source`
- **THEN** advertised `sap_read` omits `source`
- **AND** a direct invocation of `source` still returns `WRITE_SAFETY_ACTION_DENIED`

#### Scenario: Lifecycle action is pruned despite transport-control carveout

- **WHEN** policy contains `sap_admin.connect`
- **THEN** advertised `sap_admin` omits `connect`
- **AND** a direct invocation of `connect` still returns `WRITE_SAFETY_ACTION_DENIED`

### Requirement: Discovery projection composes with destination-mode projection

In destination/scoped composition, write-safety action pruning SHALL compose with existing class admission, scoped tool admission, signed safe-execute operation projection, and destination discovery filtering. It SHALL NOT broaden or replace any of those controls. In non-destination composition, the same static policy projection SHALL apply to canonical server construction and direct registration composition.

#### Scenario: Destination class filtering still applies first in composition

- **WHEN** destination access would not advertise a write-class action even without write-safety rules
- **THEN** write-safety projection does not make that action visible
- **AND** surviving access-visible actions are additionally pruned by matching deny rules

#### Scenario: Destination direct hidden call remains registered

- **WHEN** a matching deny rule hides a dynamic action in destination mode
- **THEN** a direct call using that action still reaches the destination admission and write-safety enforcement pipeline
- **AND** matching input is denied with `WRITE_SAFETY_ACTION_DENIED` rather than failing merely because the action is absent from discovery

#### Scenario: Embedding-owned non-ADT tools remain discoverable in direct composition

- **WHEN** direct `registerTools` composition shares one MCP server with tools registered outside the ADT write-safety wrapper
- **THEN** those embedding-owned tools remain visible and structurally unchanged in `tools/list`; in low-level custom composition this remains true even when such a tool has the same name as a catalogued operation absent from the actual ADT registry
- **AND** denied ADT operations or actions are still pruned according to their exact registered identities

### Requirement: Empty deny policy is discovery-identical

When `denyActions` is empty, MCP discovery structure and serialized content SHALL be equivalent to behavior before this projection. Projection SHALL be deterministic and side-effect free.

#### Scenario: Empty deny list preserves discovery

- **WHEN** policy contains no `denyActions` entries
- **THEN** tools/list names, schemas, descriptions, annotations, and ordering are unchanged

### Requirement: Static startup policy limitation is explicit

MCP documentation SHALL state that this is a static startup/embedding-policy discovery projection, not hyperfocused mode and not per-request dynamic policy pruning. Documentation SHALL state that direct invocation remains authoritatively denied even when a tool or action is hidden. Generated MCP tool pages or artifacts SHALL NOT be hand-edited for this projection.

#### Scenario: Operator documentation describes the boundary

- **WHEN** an operator reads MCP write-safety configuration documentation
- **THEN** it explains whole-tool omission, action enum pruning, direct-call enforcement, destination composition, and the static-policy limitation
