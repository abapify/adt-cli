# Spec — ADT TUI

## ADDED Requirements

### Requirement: Discovery-first read-only entry

When the TUI is started without an explicit ADT URL, it SHALL open `/sap/bc/adt/discovery` as its initial read-only location.

#### Scenario: default startup

- **WHEN** `adt repl` starts without a URL argument
- **THEN** the initial navigation target is `/sap/bc/adt/discovery`

### Requirement: Operational-area command center

The discovery page SHALL group hypermedia service links into operational areas instead of presenting only an undifferentiated link list.

#### Scenario: grouped discovery services

- **WHEN** discovery contains repository, transport, system, runtime, security, quality, workbench, or unrecognized service links
- **THEN** known links are grouped into their corresponding operational area
- **AND** unrecognized links remain visible under an explicit other-services group

### Requirement: Read-only safety boundary

The command center SHALL expose navigation and inspection only in this slice.

#### Scenario: mutating operation discovery

- **WHEN** a hypermedia link represents a mutating workflow
- **THEN** this slice does not present it as a command-center write action
