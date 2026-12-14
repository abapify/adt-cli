# Add scripted CLI workflow demo artifact

## Why

New users and reviewers currently cannot verify the core CLI workflow without
access to a live SAP system. The repository already has a fixture-backed mock
ADT server, but there is no single reproducible user-facing artifact that
shows the real CLI driving authentication, object search, source read,
checkout, and diff end to end. Without that artifact, documentation either
requires live SAP access or risks implying evidence that does not exist.

## What Changes

- Add a deterministic local demo runner that starts the existing fixture mock
  ADT server on an ephemeral localhost port, creates an isolated temporary
  HOME and workspace, and executes the real built `adt` CLI commands.
- Cover exactly the core flow: `auth login`, `search`, `source get`,
  `checkout`, and `diff`.
- Record a normalized, checked-in transcript whose dynamic port and temporary
  paths are replaced with stable placeholders. The transcript is clearly
  labeled as fixture/mock evidence, not live SAP evidence.
- Add a `--check` mode that reruns the demo and compares normalized evidence
  so documentation drift or workflow regressions fail fast without SAP
  credentials.
- Add the narrowest mock fixture support needed for a truthful program-object
  checkout path; no broad fake SAP server is introduced.
- Link the artifact from the website CLI documentation with explicit mock
  evidence labeling.

## Impact

- Affected capabilities: `adt-cli`, `adt-fixtures`, and website documentation.
- No live SAP or BTP validation is claimed or required.
- The demo uses only MOCK/TESTUSER-style fixture identities and never stores
  credentials in the repository.
- Generated temporary output remains outside git except for the curated
  normalized transcript and documentation artifact.

## Deliberately Deferred

Terminal video recording, broad mock-server expansion, live SAP validation,
and workflows beyond the five-step core demo remain out of scope.
