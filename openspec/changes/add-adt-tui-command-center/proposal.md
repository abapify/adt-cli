# Proposal — ADT TUI Command Center

## Why

`adt repl` already contains an Ink hypermedia navigator, but it starts with a raw URL prompt and exposes ADT as undifferentiated links. The user's goal is a fully featured ADT-like terminal interface for operations available through the CLI/client, starting with read-only operations.

## What changes

- Make `/sap/bc/adt/discovery` the default entry point when `adt repl` is started without a URL.
- Add a typed discovery command-center page that groups hypermedia services into ADT operational areas: Repository Browser, Transport Organizer, Quality/Checks, Workbench Analysis, Security, Runtime Diagnostics, System/Session, and extensible Other services.
- Keep the hypermedia navigator as the architectural base: SAP discovery responses drive availability instead of duplicating a brittle hard-coded command list.
- Establish a test target for `@abapify/adt-tui` and cover discovery grouping behavior.

## Stack decision

Use Ink/React rather than introducing a second TUI runtime. Evidence considered: Ink is the dominant actively maintained TypeScript TUI framework and is already integrated in this package; `@clack/prompts` is a prompt library rather than a full application surface; `@opentui/core` is newer and lower-level; blessed/neo-blessed are legacy. Ink 8 requires a React 19 migration, so upgrading Ink/React is a separate compatibility slice rather than a hidden side effect of the first read-only feature slice.

## Scope boundaries

- Read-only navigation only; mutating actions are not exposed in the command center.
- No live SAP evidence is fabricated. Tests use minimal schema-shaped local data for grouping logic.
- Full command inventory parity, object-type-specific pages, write workflows, and Ink 8/React 19 migration are follow-up slices.
