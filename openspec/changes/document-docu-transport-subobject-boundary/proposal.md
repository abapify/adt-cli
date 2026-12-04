# Document the LIMU/DOCU transport boundary

## Why

Issue #385 contains DOCU rows that currently fall through to the generic
`OBJECT_TYPE_UNSUPPORTED` path. Evidence validation shows that CTS `DOCU` is
not an independent repository object type in this SDK's supported evidence
boundary:

- SAP-generated downport code handles a documentation name as a two-character
  documentation id (`i_docname(2)`) plus the owned object key
  (`i_docname+2`) and calls `SCWB_GET_TADIR_REM` because part objects such as
  `LIMU/DOCU` belong to a main object.
- SAP's object-type reference lists independent `DOCT` (general text) and
  `DOCV` (independent documentation), but no independent `DOCU` repository
  type.
- The official ADT 3.62.1 plug-ins expose no `objectTypeInfo` or discovery
  collection for an owner-independent DOCU repository object. Their exact
  documentation evidence is owner-specific, such as the message-class
  longtext relation and `/sap/bc/adt/longtextdoc/messageclass/...` route.
- Upstream abapGit embeds program, function-group, OO, and message longtexts
  in parent-object serialization; the local abapGit serializers do not expose
  those documentation parts.

Consequently a `LIMU/DOCU` row must not be resolved by parsing its composite
name, mapped to independent DOCT/DOCV, or materialized through a guessed
owner endpoint. It needs an explicit typed unsupported diagnostic so coverage
reports distinguish an intentional evidence boundary from an ordinary missing
ADT object type.

## What Changes

- Resolve `LIMU/DOCU` rows fail-closed before metadata loading with a typed
  `DOCU_SUBOBJECT_UNSUPPORTED` diagnostic.
- Keep the row auditable as an unresolved inventory resolution and as a
  manifest unsupported entry; do not classify it as non-source because the
  documentation content is source-relevant owner payload.
- Do not alter `R3TR/DOCU`: there is no direct-row evidence for such a
  repository object, so it remains on the ordinary unsupported path.
- Do not implement owner-specific documentation endpoints or serialization in
  this slice.

## Evidence Boundary

The implementation uses static official SAP plug-in/object-type evidence,
SAP-generated downport code evidence mirrored in public sources, and upstream
abapGit implementation evidence only as non-authoritative semantic context.
No live SAP validation is claimed. No endpoint, owner mapping, payload shape,
or composite-name parse is guessed.

## Impact

Scoped to `packages/adk`, its focused transport-manifest tests, and this
OpenSpec change. No remote schema, client, CLI, storage, or dependency
change is introduced; this slice adds a public diagnostic code and manifest
behavior.
