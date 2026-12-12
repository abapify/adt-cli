---
title: ls
sidebar_position: 23
description: List ABAP objects in the repository.
---

# `adt ls`

List ABAP objects in the repository (format-aware: abapGit, AFF/gCTS). By
default, scans the current directory for serialised objects; with `--dir`, the
scan root can be changed. When no directory is supplied, `ls` scans the current
working directory; if no supported repository format is detected, it exits with
an error.

Object names use format-specific namespace notation: abapGit `#ns#` and AFF
`(ns)` filename prefixes are reported as `/NS/` object names, and the final
object-name URI segment is percent-encoded.

## Options

| Flag                    | Description                                                |
| ----------------------- | ---------------------------------------------------------- |
| `--json`                | Output as JSON.                                            |
| `-t, --type <types>`    | Filter by object type (comma-separated, e.g. `CLAS,INTF`). |
| `-o, --output <file>`   | Write output to file.                                      |
| `-d, --dir <directory>` | Directory to scan (default: current directory).            |

## ENHO subtype evidence

Enhancement implementations (`ENHO`) have incompatible ADT subtype collections.
`ls` therefore does not emit the stale, unevidenced `enhancements/enhobjects`
collection. For abapGit it reads the sibling `<name>.enho.xml` `TOOL` value:
`HOOK_IMPL` maps to `enhancements/enhoxhh`, and `BADI_IMPL` maps to
`enhancements/enhoxhb`. AFF metadata is recognized by its required `header`
plus either the current root `formatVersion` or legacy `header.formatVersion`,
rather than an optional `$schema` URI. For AFF it
reads `<name>.enho.json`: v2 `sourceCodePlugin` maps to `enhoxhh`; v2
`badiImplementation` and coherent BAdI-only v1 metadata map to `enhoxhb`. Both
the current v1 `generalInformation.enhancementSpot` shape and the legacy root
`enhancementSpot`/`referencedObjects` shape are accepted when complete and
non-contradictory.

Files with missing, malformed, unsupported, or contradictory subtype evidence
are omitted from the object payload and reported on stderr. Other ENHO tool
kinds are not guessed.

## Examples

```bash
# List the current checkout
adt ls

# Only classes and interfaces in a sibling repo
adt ls -d ../another-repo -t CLAS,INTF

# JSON, filter and save
adt ls -t DDLS,DCLS --json -o cds-objects.json
```

## See also

- [`checkout`](./checkout) / [`import`](./import) — produce the
  directory structure that `ls` reads
- [`search`](./search) — search SAP directly
