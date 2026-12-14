# Design: scripted CLI workflow demo artifact

## Architecture

The demo is a repository-local TypeScript runner plus a small shell entrypoint.
The runner imports `createMockAdtServer` from `@abapify/adt-fixtures`, starts it
on an ephemeral localhost port, creates a temporary workspace containing an
`adt.config.js`, and sets `HOME` to an isolated temporary directory for every
CLI child process. This proves the real CLI auth-command and session-state flow
without reading or mutating a developer's `~/.adt` state. It does not prove
credential verification: the mock session endpoint accepts the fixture login
without validating the password.

The demo workspace config intentionally uses:

- SID `MOCK`
- user `TESTUSER`
- password `MOCK_PASSWORD`
- a loopback URL whose port is assigned by the operating system

Those values are fixture labels, not real tenant or SAP credentials.

## Evidence model

The runner captures command, exit code, stdout, and stderr for the five steps
in order. It writes raw evidence only under `tmp/` and produces a normalized
transcript by replacing the ephemeral port and temporary filesystem locations
with stable placeholders. `--check` regenerates the same normalized evidence
and compares it with the checked-in transcript. This is deterministic even
though ports and temporary directories are intentionally nondeterministic.

## Fixture scope

The mock server already supports sessions, quick search, object metadata,
source reads, and many object routes. The demo uses the existing sanitized
`ZTEST_PROGRAM` program metadata shape. Only narrow program-specific quick
search and source fixture routing is added so checkout and diff can use the
same coherent object identity. No broad SAP emulation is added.

## Documentation contract

The website artifact is product evidence, not marketing copy. It must state
that the transcript is fixture/mock evidence, that live SAP behavior is not
claimed, and exactly how a developer can rerun or check the demo locally.
