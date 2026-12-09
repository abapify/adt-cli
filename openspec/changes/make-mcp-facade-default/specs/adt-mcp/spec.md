# adt-mcp Specification Delta

## ADDED Requirements

### Requirement: Canonical Facade Default Tool Surface

The absent/default MCP tool surface SHALL resolve to `facade` in the shared resolver used by stdio and HTTP server construction. Explicit server options SHALL win over `MCP_TOOL_SURFACE`; invalid values SHALL fail fast. The exact modes `full`, `facade`, and `both` SHALL be preserved; no fine-grained capability is removed.

#### Scenario: Absent configuration resolves to the facade

- **WHEN** neither server options nor `MCP_TOOL_SURFACE` configure a tool surface
- **THEN** the resolved surface is `facade`
- **AND** `tools/list` advertises exactly `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`
- **AND** fine-grained tools such as `get_source` and `search_objects` are absent

#### Scenario: Explicit full escape hatch

- **WHEN** the surface is explicitly configured as `full` through server options or `MCP_TOOL_SURFACE`
- **THEN** only fine-grained tools are registered and facade tools are absent

#### Scenario: Explicit both transitional surface

- **WHEN** the surface is explicitly configured as `both`
- **THEN** fine-grained tools and facade tools are both registered

#### Scenario: Server options win over environment

- **WHEN** server options configure `full` and `MCP_TOOL_SURFACE` is `facade`
- **THEN** the resolved surface is `full`

#### Scenario: Invalid values fail fast

- **WHEN** server options or `MCP_TOOL_SURFACE` provide a value outside `full`, `facade`, and `both`
- **THEN** server construction throws `McpToolSurfaceConfigError` before any listener starts

### Requirement: Canonical Facade Truthful Action Coverage

The canonical facade SHALL provide complete coverage for the currently modeled projection actions. Coarse `gcts`, coarse `certificates`/`flp` dispatch, and generic `operation`/`parameters` dispatch SHALL remain deliberately unimplemented and fail closed. Facade descriptions SHALL NOT describe the implemented production facade as experimental or partial.

#### Scenario: Projected canonical steps resolve against implemented actions

- **WHEN** the benchmark inspects every canonical projected scripted step
- **THEN** the referenced facade tool exists in the implemented production facade `tools/list` surface
- **AND** the step action is present in that tool's actual `tools/list` action enum

#### Scenario: Coarse gcts is an intentional exclusion

- **WHEN** the benchmark compares projected `sap_admin` actions against implemented typed actions
- **THEN** coarse `gcts` is documented as intentionally excluded/unimplemented
- **AND** it is not counted as missing coverage
- **AND** every other typed projection action is implemented

#### Scenario: Composite write boundaries remain documented

- **WHEN** composite write actions such as `create_object_with_source` or `create_request_with_task` are described
- **THEN** documentation preserves the exact activation and no-rollback boundaries

#### Scenario: Impact analysis boundary remains truthful

- **WHEN** `sap_navigate` `impact` is described
- **THEN** documentation states it is a deterministic client-side references+callers composite, not SAP-native transitive closure

### Requirement: Benchmark Redesign and Initial Ratchet Schema Budgets

The benchmark SHALL measure the explicit full fine-grained baseline, the implemented production facade, and the optimized projection through explicit surface modes. The headline comparison SHALL be baseline versus production facade. The artifact SHALL NOT claim implemented facade actions are projection-only. Initial ratchet schema budgets SHALL be enforced in CI.

#### Scenario: Measurement is environment-independent

- **WHEN** the benchmark measures any surface
- **THEN** it passes an explicit surface mode so a developer machine `MCP_TOOL_SURFACE` cannot alter measurement

#### Scenario: Budget violations fail with explicit messages

- **WHEN** a production facade measurement exceeds an initial ratchet budget — facade `tools/list` over 40000 UTF-8 bytes or 10000 approximate heuristic tokens, aggregate input schemas over 32000 bytes or 8000 tokens, or any individual input schema over 15000 bytes or 3750 tokens
- **THEN** the benchmark test/check fails with a deterministic message naming the measurement and the budget
- **AND** the artifact states these are initial ratchet budgets, not proof of optimal ergonomics

#### Scenario: Truthful artifact semantics

- **WHEN** the generated artifact is inspected
- **THEN** it distinguishes the full fine-grained baseline, the implemented production facade with status `implemented_production_default`, and the optimized projection target
- **AND** no language claims the implemented production facade is partial, experimental, or absent from the default production surface

#### Scenario: Coverage mismatches fail the benchmark check

- **WHEN** a canonical projected scripted step does not resolve to an implemented facade action, the optimized projection models an action missing from production beyond documented intentional exclusions, or production implements a facade action absent from the optimized projection model
- **THEN** the benchmark check fails with a deterministic facade action coverage message
- **AND** intentionally unimplemented coarse `gcts` remains the only documented projection exclusion

### Requirement: Migration Documentation

Public documentation SHALL state that the default surface is `facade`, that `MCP_TOOL_SURFACE=full` or `--tool-surface full` restores the fine-grained-only advanced surface, that `both` is the transitional/debug surface, that explicit server options beat the environment, and that invalid values fail startup. The pre-1.0 migration impact SHALL be documented: clients relying on fine-grained tool names without configuring a surface must opt in, and no fine-grained capability is removed.

#### Scenario: Migration impact is documented

- **WHEN** an operator reads the README, HTTP deployment documentation, or website MCP overview
- **THEN** the default surface, escape hatches, precedence, fail-fast behavior, and pre-1.0 migration impact are documented without marketing claims

#### Scenario: No live SAP validation is claimed

- **WHEN** benchmark or facade evidence is presented
- **THEN** it is identified as offline registration/mock/fixture evidence and no live SAP validation is claimed

#### Scenario: Embedded fine-grained consumers opt in explicitly

- **WHEN** an embedded consumer depends on exact fine-grained tool names — for example signed ADT Server invocation constraints or the current Pilot workflow
- **THEN** that consumer selects the advanced `full` surface explicitly rather than silently relying on the pre-migration default
- **AND** this explicit embedded selection does not change the canonical facade default for independent stdio/HTTP servers

#### Scenario: Generated tool reference states surface availability

- **WHEN** an operator opens a generated MCP tool reference page
- **THEN** the page states whether the tool is part of the default canonical facade surface or requires the explicit advanced `full`/`both` surface
- **AND** that availability classification is derived from the owning tool-surface registry rather than a duplicated hand-maintained tool list
