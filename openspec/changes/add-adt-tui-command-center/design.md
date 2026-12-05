# Design — ADT TUI Command Center

## Architecture

ADT is already hypermedia-driven. The TUI should therefore not duplicate every CLI command as a brittle static tree. The first architecture layer is:

1. SAP discovery response → service links
2. grouping projection → operational areas recognizable to ADT/Eclipse users
3. file-based typed pages for important routes
4. generic hypermedia page as a fail-open fallback for unknown services

This preserves coverage of client-visible read-only operations while allowing typed pages to grow incrementally.

## Initial read-only inventory

The implementation-oriented inventory groups existing read-only operations as follows:

- Discovery/system: `discovery`, `info`, `auth status`, `user`, `capabilities`
- Repository/navigation: `ls`, `search`, `get`, `source`, object read commands, `wb outline/definition/callers/callees/where-used`
- Transport read operations: CTS list/search/tree, transport object inspection
- Diagnostics/quality read operations: dumps/traces, check output, source history
- Security read operations: STRUST list/get
- FLP read operations: list catalogs/groups/tiles/get tile

Mutating operations (checkout/checkin/create/delete/lock/unlock/activation/import/changeset writes) are explicitly outside this first slice.

## Route behavior

`adt repl` without arguments starts at `/sap/bc/adt/discovery`. Passing an explicit URL still starts there; passing an empty string preserves the manual URL prompt path.

## Dependency policy

No new dependency is introduced in this slice. Ink remains the TUI runtime because it is already integrated, typed, React-based, actively maintained, and far more widely adopted than lower-level alternatives. Ink 8 is not pulled in blindly because current Ink 8 peer metadata requires React 19 while the workspace is on React 18.
