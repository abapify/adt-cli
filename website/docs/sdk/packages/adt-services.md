---
title: '@abapify/adt-services'
description: 'Transport-agnostic ADT service layer shared by adt-cli and adt-mcp'
---

# `@abapify/adt-services`

Transport-agnostic ADT service layer shared by adt-cli and adt-mcp

## Install

```bash
bun add @abapify/adt-services
```

## What's inside

| Export                    | Purpose                                             |
| ------------------------- | --------------------------------------------------- |
| `services/connection`     | ADT connection/discovery helpers                    |
| `services/source`         | Source read/write with the SAP lock protocol        |
| `services/source-history` | Source version history                              |
| `services/check`          | ATC-style syntax checks                             |
| `services/checkin`        | Plan/diff/apply local changes to SAP                |
| `services/changeset`      | Transactional batch operations                      |
| `services/import`         | Transport/object import into the filesystem         |
| `services/cts`            | CTS transport queries                               |
| `services/badi`           | BAdI implementation workflows                       |
| `services/classic-badi`   | Classic BAdI workflows                              |
| `utils/adt-client-v2`     | `getAdtClientV2()` — authenticated v2 client helper |
| `utils/auth`              | `~/.adt` session/credential bridge                  |
| `utils/destinations`      | Destination resolution                              |
| `utils/format-loader`     | Object format plugin loading                        |
| `utils/lock-helpers`      | Lock/unlock convenience wrappers                    |
| `utils/progress-reporter` | Structured progress callbacks for transports        |

## Usage

```ts
import { getAdtClientV2, SourceService } from '@abapify/adt-services';

const client = getAdtClientV2();
const source = new SourceService();
const result = await source.read(client, '/sap/bc/adt/oo/classes/zcl_test');
```

## Architecture

```
adt-cli (commander) ──┐
                      ├──► @abapify/adt-services ──► adt-client / adk / adt-locks
adt-mcp (MCP tools) ──┘
```

The reverse direction (`adt-services` → `adt-cli`/`adt-mcp`) is forbidden.
`@abapify/adt-cli` re-exports these services from its own `index.ts` for
backwards compatibility.

## Transport acquisition diagnostics

`ImportService.importTransport()` may return optional `acquisitionDiagnostics`
and include the same object under `import.acquisitionDiagnostics` in metadata
sidecars when `saveTrMetadata` is enabled. Version 1 contains `schemaVersion: 1`
and an `omissions` array with CTS object identity (`pgmid`, `type`, `name`) and
`diagnostic: SOURCE_UNAVAILABLE_UNLOADED_GENERIC`.

Each sidecar's `import.transports` names the normalized, deduplicated requested
transport scope. Its import counts and acquisition diagnostics aggregate that
scope, rather than only the transport named by that individual sidecar.

This diagnostic means the ADK fallback has no loaded data. It must not be
serialized as a default-only object or treated as a proved deletion. Original
`results.failed` statistics are preserved. A caller may continue available-code
review when every failed object is explained by this versioned, scope-bound
contract; missing, unknown or unmatched diagnostics do not classify other
failures. Authentication, unsafe paths and unrelated errors are not converted
into this acquisition omission. Loaded generic objects and registered typed
objects retain their existing serializer behavior. CLI and MCP use this shared
service contract; no new command flags are required.

Existing files for omitted objects are preserved and can be stale. Do not treat
them as freshly acquired output or infer deletion. Compare the inventory and
diagnostics with acquired source before reviewing retained files as current code.

### Import materialization digests

With `saveTrMetadata`, each sidecar also carries `import.materialization` with
`schemaVersion: 1`. Every object entry contains sorted `objectKeys` and a sorted
`files` array; each file has a slash-separated `path` relative to the import
output directory and the `sha256` of the bytes read after a successful import.
Entries are built centrally from successful plugin `filesCreated` results.
Reported entries are filesystem paths exactly as written by the plugin:
absolute paths are preferred, and relative paths carry normal process-cwd
semantics — they are never interpreted relative to the output directory.
The output directory and each reported file are canonicalized with
`realpath` before containment and hashing, so a symlinked file is digested
at its canonical target path and a link whose target escapes the output
directory fails the batch before any file read.
Failed writes, empty `filesCreated` lists, unsafe paths, or conflicting
duplicate/ambiguous writes have no materialization entry; identical repeated
file reports are deduplicated before hashing. Zero-byte files are legitimate
output and are digested like any other file. A reported path resolving outside
the output directory fails that object batch before any file read. An entry never proves that a deletion
occurred. Digests describe the bytes observed during that import only:
consumers must re-read and verify the current file bytes before relying on one.

## Source

- Source: [`packages/adt-services`](https://github.com/abapify/adt-cli/blob/main/packages/adt-services)
- README: [`packages/adt-services/README.md`](https://github.com/abapify/adt-cli/blob/main/packages/adt-services/README.md)
