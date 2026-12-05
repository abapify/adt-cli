---
title: Format comparison — abapGit vs AFF
sidebar_position: 9
description: Side-by-side comparison of the two serialisation formats adt-cli supports.
---

# Format comparison: abapGit vs AFF

## Goal

Pick the right `--format` for `adt checkout`, `adt checkin`, and
`adt import`. Both formats are supported by adt-cli via plugins:

- `--format abapgit` — the classic abapGit layout (`@abapify/adt-plugin-abapgit`). Default.
- `--format aff` — SAP AFF layout (`@abapify/adt-plugin-gcts`). `gcts` is only a legacy alias.

## Side-by-side

| Aspect                | **abapGit classic**                                                         | **AFF**                                                  |
| --------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------- |
| Primary driver        | abapGit (client-side)                                                       | SAP AFF object serialization                             |
| Source extension      | `.<type>.abap` (e.g. `zcl_foo.clas.abap`)                                   | `.<type>.abap`                                           |
| Metadata format       | **XML** (`<DD02V>`, `<VSEOCLASS>`, ...)                                     | **JSON** (`{ "header": { ... } }`)                       |
| Metadata extension    | `.<type>.xml`                                                               | `.<type>.json`                                           |
| DDL source            | `.ddls.asddls`                                                              | `.ddls.acds`                                             |
| Includes (class)      | `zcl_foo.clas.locals_imp.abap`, `...locals_def.abap`, `...testclasses.abap` | Same filenames, plus a JSON index                        |
| Package folder layout | Flat (one dir per TADIR package)                                            | Hierarchical (nested directories mirror nested packages) |
| Object index          | _(none — files are the index)_                                              | `.aff-manifest.json` at the root                         |
| Typical consumer      | Local git client, CI pipelines                                              | AFF-compatible Git tooling                               |
| Standardised by       | abapGit community                                                           | SAP (AFF = ABAP File Format)                             |
| File encoding         | UTF-8                                                                       | UTF-8                                                    |
| Line endings          | LF                                                                          | LF                                                       |

## Example: a single class

**abapGit:**

```
src/
  zcl_demo.clas.abap
  zcl_demo.clas.xml
  zcl_demo.clas.locals_imp.abap
  zcl_demo.clas.testclasses.abap
```

`zcl_demo.clas.xml` (excerpt):

```xml
<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS" serializer_version="v1.0.0">
 <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
   <VSEOCLASS>
    <CLSNAME>ZCL_DEMO</CLSNAME>
    <LANGU>E</LANGU>
    <DESCRIPT>Demo class</DESCRIPT>
   </VSEOCLASS>
  </asx:values>
 </asx:abap>
</abapGit>
```

**AFF:**

```
src/
  zmypkg/
    zcl_demo/
      zcl_demo.clas.abap
      zcl_demo.clas.json
      zcl_demo.clas.locals_imp.abap
      zcl_demo.clas.testclasses.abap
```

`zcl_demo.clas.json`:

```json
{
  "formatVersion": "1",
  "header": {
    "description": "Demo class",
    "originalLanguage": "en"
  },
  "class": {
    "classCategory": "generalObjectType",
    "classPoolType": "classPool"
  }
}
```

## Example: a table

| File                    | abapGit                      | AFF                        |
| ----------------------- | ---------------------------- | -------------------------- |
| `zt_customer.tabl.xml`  | ✅ (XML, DD02V/DD03P nested) | ❌                         |
| `zt_customer.tabl.json` | ❌                           | ✅ (JSON, flat `fields[]`) |

No `.abap` for DDIC objects in either format — they're metadata-only.

## Pick the right format

| You want to...                                  | Use                                 |
| ----------------------------------------------- | ----------------------------------- |
| Store ABAP in GitHub and round-trip via abapGit | **abapgit**                         |
| Use SAP AFF JSON object serialization           | **aff**                             |
| Interop with existing abapGit repos             | **abapgit**                         |
| Start fresh with SAP-standard file formats      | **aff**                             |
| Validate with `xmllint`                         | **abapgit** (XML schemas available) |
| Use standard JSON tooling (jq, JSON Schema)     | **aff**                             |

The legacy `--format gcts` name still resolves to this AFF serializer for
migration compatibility. It does **not** provide the database-blob
`.asx.json` layout observed in real gCTS repositories; that layout is planned
as a separate plugin.

## Switching between them

`adt checkin` and `adt import` accept `--format` — the same source package
can be serialised both ways:

```bash
adt checkout package \$ZDEMO ./abapgit --format abapgit
adt checkout package \$ZDEMO ./aff     --format aff

# Round-trip back with either
adt checkin ./abapgit -p \$ZDEMO -t $TR
adt checkin ./aff     -p \$ZDEMO -t $TR --format aff
```

The two directories are **not** byte-equivalent — same SAP objects, different
serialisations.

## See also

- [abapGit roundtrip](./abapgit-checkout-checkin)
- [gCTS workflow](./gcts-workflow)
- [`@abapify/adt-plugin-abapgit`](/sdk/packages/adt-plugin-abapgit) — abapGit serialiser
- [`@abapify/adt-plugin-gcts`](/sdk/packages/adt-plugin-gcts) — gCTS/AFF serialiser
