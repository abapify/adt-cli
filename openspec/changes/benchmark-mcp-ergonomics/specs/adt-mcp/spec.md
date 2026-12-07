## ADDED Requirements

### Requirement: Deterministic offline MCP ergonomics benchmark

The MCP package SHALL provide a deterministic benchmark that inspects the real registered MCP tool surface through the MCP SDK without contacting SAP. The benchmark SHALL report exact tool count, compact serialized `tools/list` UTF-8 bytes and characters, input-schema UTF-8 bytes and characters, and a clearly labelled approximate token estimate that discloses its heuristic.

#### Scenario: Benchmark inspects real registration offline

- **GIVEN** the benchmark runner executes in the repository
- **WHEN** it connects to the in-process MCP server surface
- **THEN** it uses the same `createMcpServer()` registration path as production and does not create an ADT client or perform a SAP request

#### Scenario: Token estimate is not represented as exact

- **WHEN** the benchmark artifact includes token estimates
- **THEN** the heuristic is stated beside the estimate and the value is labelled approximate rather than exact

### Requirement: Canonical scripted task coverage

The benchmark SHALL define canonical scripted agent tasks covering object read, object search, safe source modification, activation, ATC quality, AUnit quality, transport inspection, transport creation, object creation, checkin, and dependency or navigation workflows. Each task SHALL name the current fine-grained MCP tool sequence and SHALL be validated against the advertised tool surface.

#### Scenario: Current tool sequence is covered

- **WHEN** a canonical task references a current MCP tool
- **THEN** the benchmark verifies that the tool is present in the measured `tools/list` result

#### Scenario: Task evidence remains connected to source

- **WHEN** implementation evidence for a canonical sequence moves or disappears
- **THEN** benchmark validation fails rather than silently treating the sequence as current

### Requirement: Intent facade comparison is projection-only

The benchmark SHALL model the proposed intent-based facade shape as projection data only and SHALL compare projected surface cost and canonical-task round trips with the measured fine-grained surface. The benchmark SHALL NOT register or implement the projected facade as production MCP tools.

#### Scenario: Artifact labels projection boundary

- **WHEN** a consumer reads the machine-readable or human-readable artifact
- **THEN** the intent facade comparison is explicitly labelled as projection-only and not implemented product behavior

#### Scenario: Projected tools are not registered

- **WHEN** the real production MCP server lists tools
- **THEN** the benchmark-only facade names are absent unless a separate future product change intentionally implements them

### Requirement: Benchmark artifacts cannot silently drift

The MCP package SHALL emit deterministic machine-readable JSON and human-readable Markdown benchmark artifacts and SHALL provide regression freshness validation that fails when the real MCP surface changes without regenerating the artifacts.

#### Scenario: Tool schema changes without regeneration

- **GIVEN** a registered tool schema or description changes
- **WHEN** benchmark freshness validation runs
- **THEN** it fails because the committed artifact bytes no longer match the recomputed deterministic artifact bytes

#### Scenario: Maintainer reruns benchmark

- **WHEN** a maintainer runs the documented update target
- **THEN** the JSON and Markdown artifacts are regenerated deterministically with no timestamp or random content

### Requirement: Benchmark evidence boundaries are explicit

The benchmark artifacts and documentation SHALL state that no live SAP validation was performed, scripted execution measures correct-sequence MCP round trips rather than real LLM agent success, and tool-selection error rate is not inferred from static heuristics.

#### Scenario: Reader inspects evidence boundaries

- **WHEN** a reader opens the human-readable report
- **THEN** the report includes those limitations before presenting comparison conclusions
