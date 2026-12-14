---
title: Scripted workflow demo
sidebar_position: 2
description: Reproducible fixture-backed CLI demo for auth, search, source, checkout, and diff.
---

# Scripted CLI workflow demo

This page documents a reproducible local demo of the core `adt` CLI workflow:

1. `adt auth login`
2. `adt search`
3. `adt source get`
4. `adt checkout`
5. `adt diff`

::: important Fixture/mock evidence only
The demo executes the real CLI against the repository's fixture-backed mock ADT
server. It is **not** live SAP or BTP evidence and must not be read as proof of
behavior against a real SAP system. `MOCK`, `TESTUSER`, `MOCK_PASSWORD`, and
`ZTEST_PROGRAM` are fixture identities only.
:::

## Why this artifact exists

The demo is a trust artifact for the CLI workflow. It proves that the checked-in
CLI can execute the five-step flow end to end without requiring SAP credentials,
while keeping the evidence boundary explicit. It is intentionally small: it is
not a broad SAP emulator, a terminal-cast marketing asset, or a substitute for
live-system validation.

## Run it locally

From the repository root, with dependencies installed:

```bash
./scripts/demo-cli-workflow.sh --check
```

The script first builds `adt-cli` and its workspace dependencies through Nx,
then starts the mock ADT server on an ephemeral loopback port. It creates an
isolated temporary workspace and temporary `HOME`, writes a local
`adt.config.js` containing only the mock destination and the diff command
plugin, and executes the real CLI binary as a child process.

A passing run ends with output similar to:

```text
CLI workflow demo check passed (5/5 steps executed against fixture mock server).
```

To run the demo without comparing the checked-in transcript:

```bash
./scripts/demo-cli-workflow.sh
```

Generated evidence is written under `tmp/cli-workflow-demo/`:

- `transcript.md` — normalized deterministic transcript
- `raw-transcript.md` — unnormalized transcript with the actual ephemeral port
  and temporary paths from that run

The `tmp/` output is disposable local evidence and is not part of the curated
documentation artifact.

## Checked-in transcript

The canonical normalized transcript is checked in at:

- [cli-workflow-demo.transcript.md](pathname:///demo/cli-workflow-demo.transcript.md)

It shows the exact CLI commands, exit codes, stdout, stderr, and the mock HTTP
request trace. Ephemeral ports and temporary filesystem locations are replaced
with `<EPHEMERAL_PORT>`, `<DEMO_WORKSPACE>`, `<DEMO_HOME>`, and `<REPO_ROOT>`
so that `--check` can compare output deterministically across machines.

## Updating the transcript after an intentional behavior change

Maintainers can refresh the canonical artifact after reviewing the behavior
change:

```bash
./scripts/demo-cli-workflow.sh --update
```

Review the resulting diff carefully. A transcript update is appropriate only
when the CLI output or fixture behavior changed intentionally; otherwise treat
the mismatch as a regression.

## Environment isolation and safety

- The demo never reads or writes the developer's real `~/.adt` session store.
- The mock destination uses loopback HTTP only; the credentials are non-secret
  fixture strings.
- No transport, real tenant, real user, or live SAP system name is used.
- The demo is read-only against fixture state: checkout writes only to the
  temporary workspace, and diff compares those local files with fixture
  responses.

## Current limitations

- The fixture server is intentionally narrow and does not emulate SAP broadly.
- The mock session endpoint accepts the fixture login without password
  verification. The auth step therefore covers CLI session/config flow, not
  credential validation semantics.
- The transcript captures the current dependency warning emitted on stderr by
  the real CLI rather than hiding it; this keeps the evidence faithful.
- The diff command's generic status text says `Fetching ... from SAP`; in this
  artifact that target is the loopback fixture mock server, not a live SAP
  system.
- No live SAP/BTP validation is claimed. Live validation, when available, must
  be documented separately.
