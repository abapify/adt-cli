# ADT CLI Specification

## ADDED Requirements

### Requirement: Scripted core workflow demo

The repository MUST provide a reproducible scripted demo that executes the real
`adt` CLI against the fixture-backed mock ADT server for authentication,
object search, source read, checkout, and diff.

#### Scenario: Demo runs without live SAP credentials

- **GIVEN** the repository dependencies are installed and the CLI is built
- **WHEN** a developer runs the documented demo command locally
- **THEN** the demo starts the fixture mock ADT server on an ephemeral
  loopback port
- **AND** executes `adt auth login`, `adt search`, `adt source get`,
  `adt checkout`, and `adt diff` in that order
- **AND** does not require live SAP or BTP credentials

#### Scenario: Authentication state is isolated

- **WHEN** the demo executes CLI commands
- **THEN** each command uses an isolated temporary `HOME`
- **AND** the developer's real `~/.adt` sessions and configuration are not
  read or mutated

#### Scenario: Evidence is explicitly fixture-backed

- **WHEN** demo output or documentation is rendered
- **THEN** it is labeled as fixture/mock evidence
- **AND** it does not claim live SAP or BTP validation
- **AND** it uses MOCK/TESTUSER-style identities rather than real-looking
  tenants, users, systems, or transports

### Requirement: Machine-checkable demo evidence

The repository MUST provide deterministic machine verification for the demo
path so regressions in the five-step workflow are detected without live SAP.

#### Scenario: Check mode detects drift

- **WHEN** a developer or CI job runs the documented demo check command
- **THEN** the demo is re-executed against fixture evidence
- **AND** normalized command evidence is compared with the checked-in
  transcript
- **AND** a mismatch exits non-zero with a useful diff-oriented message

#### Scenario: Nondeterministic values are controlled

- **WHEN** ephemeral ports or temporary directories appear in captured output
- **THEN** they are replaced by stable placeholders before comparison
- **AND** command order, exit status, stdout, and stderr remain visible in the
  artifact

### Requirement: Website-discoverable documentation

The scripted demo artifact MUST be discoverable from the user-facing CLI
documentation.

#### Scenario: Developer finds reproduction steps

- **WHEN** a developer browses the CLI documentation
- **THEN** a linked page or section explains the exact commands to run and
  check the demo
- **AND** the page links or embeds the checked-in transcript
- **AND** the mock/fixture evidence boundary is stated before the transcript
