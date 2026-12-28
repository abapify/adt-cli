---
trigger: always_on
description: Neutral identifiers only — all test fixtures, tests, scripts, docs and examples must use DEV/DEVK-prefixed SAP system ids and transport numbers; real-world sids are forbidden in the repository.
---

# Public Identifier Policy (Neutral DEV Sids Only)

**Never commit real-world SAP system identifiers** — system sids, transport
numbers, task numbers, hostnames, or client numbers that exist (or existed) in
any real landscape — into this repository, in any file type.

## Required convention

All test fixtures, test files, scripts, docs, examples, and commit messages use
**neutral `DEV`/`DEVK`-prefixed placeholders** only:

- System sid: `DEV`
- Transport numbers: `DEVK` + 6 digits (e.g. `DEVK958193`)
- Task/subtask numbers: same pattern under their transport
- Client numbers: `100` (the SAP default demo client); `200` is allowed as a
  second synthetic client for tests that need distinguishable clients (e.g.
  override assertions). Never use a client that exists in a real landscape.
- Hostnames: `dev.example.com` (or `<purpose>.example.com`)

Only `DEV`/`DEVK` is allowed. **Any other sid-like prefix is forbidden** — do
not document, enumerate, or "test" other prefixes either: naming a real prefix
in a rule, comment, or fixture is itself a leak.

## Why

A past incident shipped real transport numbers inside public test fixtures.
Removing them later required a sanitization PR **and** a history-purge request,
and the strings remain reachable in old tags forever. Prevention at write time
is the only reliable control — deletion does not un-leak.

## Enforcement

- **Review (strict):** `REVIEW.md` lists real-world identifiers as a
  non-negotiable gate — reviewers must reject any diff containing them and
  require `DEVK` replacements before re-review.
- **CI (planned):** no identifier scrub scan is wired into CI yet — until it
  lands, a red scan cannot block a merge and enforcement is review-time only.
  Wire the scan into CI as a follow-up, and never weaken its patterns.
- **Local:** where installed, a pre-push identifier scan (husky hook +
  scrub script) guards local pushes. Treat it as a convenience on individual
  machines, not a repository guarantee.
- **Agents:** when writing tests or fixtures, derive identifiers from the
  `DEVK958193`-style examples already used in the test suite. If an existing
  fixture uses a non-`DEVK` sid, replace it in the same change instead of
  copying it forward.
- **Agents (preflight):** run `scripts/oss-preflight.sh "text"` on the exact
  final text before EVERY public post — issue bodies and comments, PR
  descriptions, review replies. Exit 0 = safe to post; exit 1 = forbidden
  content; exit 2 = the scan itself failed, which also means do not post.

## Public issue reports

When filing or commenting on public issues about identifier leaks, describe
the **class** of the finding — counts, locations, and the _shape_ of the
pattern (e.g. "a transport-style token", "a real-system hostname") — never
the actual leaked identifiers themselves. They are already public in git
history; quoting them again in a new issue adds no value and spreads them
to one more surface. The same discipline applies to reproduction snippets:
synthesize a `DEVK`-convention example instead.

## Quick self-check before committing

Scan your staged diff for sid-like strings (`XXK999999` where `XX` is not
`DEV`-derived, `XX999999` system-style ids, real hostnames). Anything that
looks like it came from a real system gets replaced with the neutral
convention above before the commit is created.
