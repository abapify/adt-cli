---
title: '@abapify/adt-plugin-gcts'
description: AFF format plugin with a legacy gCTS alias.
---

# `@abapify/adt-plugin-gcts`

FormatPlugin implementing the AFF (ABAP File Format) on-disk layout. The
canonical format id is `aff`; `gcts` remains a legacy compatibility alias and
does not imply database-blob `.asx.json` gCTS layout support. Self-registers
on import.

## Install

```bash
bun add @abapify/adt-plugin-gcts
```

## Public API

```ts
export { gctsFormatPlugin } from '@abapify/adt-plugin-gcts';
export { gctsPlugin, GctsPlugin, default } from '@abapify/adt-plugin-gcts';

export {
  getHandler,
  getSupportedTypes,
  isSupported,
  createHandler,
} from '@abapify/adt-plugin-gcts';
```

## Usage

```bash
adt export --format aff ./src --transport DEVK900001
```

## Dependencies

- `@abapify/adt-plugin`, `@abapify/adk`

## Why a single plugin for both gCTS and AFF?

gCTS (git-enabled CTS) and AFF (`SAP/abap-file-formats`) use the same
on-disk layout: JSON metadata, AFF-specific extensions, `(ns)` bracket
namespace folders. A single `--format gcts` (alias: `--format aff`) serves
both communities. The open question on naming is tracked in
`docs/roadmap/epics/e06-gcts-format-plugin.md`.

## Filename conventions

| Object | Metadata            | Source                                                            |
| ------ | ------------------- | ----------------------------------------------------------------- |
| CLAS   | `<name>.clas.json`  | `<name>.clas.abap` (+ `.locals_def.abap`, `.testclasses.abap`, …) |
| INTF   | `<name>.intf.json`  | `<name>.intf.abap`                                                |
| PROG   | `<name>.prog.json`  | `<name>.prog.abap`                                                |
| FUGR   | `<name>.fugr.json`  | — (FM files handled separately)                                   |
| DOMA   | `<name>.doma.json`  | —                                                                 |
| DTEL   | `<name>.dtel.json`  | —                                                                 |
| TABL   | `<name>.tabl.json`  | —                                                                 |
| TTYP   | `<name>.ttyp.json`  | —                                                                 |
| DEVC   | `package.devc.json` | —                                                                 |
| DDLS   | `<name>.ddls.json`  | `<name>.ddls.acds`                                                |
| DCLS   | `<name>.dcls.json`  | `<name>.dcls.acds`                                                |

vs abapGit: metadata is **JSON** (not XML) and CDS uses canonical AFF
**`.acds`** (abapGit uses `.asddls` / `.asdcls`).

## Architecture

This plugin is a peer of `@abapify/adt-plugin-abapgit`:

- `FormatPlugin` (declarative contract) is in `src/lib/format/gcts-format.ts`
- `AdtPlugin` (higher-level import behaviour) is in `src/lib/gcts-plugin.ts`
- Per-object-type handlers live in `src/lib/handlers/objects/` and
  auto-register through the `createHandler` factory in `handlers/base.ts`

See [`AGENTS.md`](https://github.com/abapify/adt-cli/blob/main/packages/adt-plugin-gcts/AGENTS.md) for internal conventions.

## See also

- [`adt-plugin-abapgit`](./adt-plugin-abapgit), [`adt-plugin-gcts-cli`](./adt-plugin-gcts-cli)
- [gCTS contracts](../contracts/gcts)
