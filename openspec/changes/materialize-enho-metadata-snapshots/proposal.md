## Why

Direct `R3TR/ENHO` rows can represent BAdI enhancement-implementation
containers when explicit transport evidence proves workbench subtype
`ENHO/XHH`. The official SAP enhancement plugin declares `ENHO/XHH`, Atom
discovery category scheme `http://www.sap.com/wbobj/enhancements`, and term
`enhoxhh`; the repository already has a typed enhoxhh metadata contract and an
abapGit ENHO serializer. Without an explicit snapshot contract these rows remain
unsupported even though active-head object metadata can be loaded read-only and
serialized without inventing BAdI implementation, filter, hook, or source data.

## What Changes

- Add a discovery-mediated, response-typed read-only client operation for ENHO/XHH
  metadata using exact Atom category scheme `http://www.sap.com/wbobj/enhancements`
  and term `enhoxhh`. Missing, ambiguous, or unsafe discovery evidence fails
  closed; no platform `wbobj2` path or unverified REST route is inferred.
- Extend the existing ADK BAdI model with typed read-only metadata loading while
  preserving its existing create/source/lock/delete behavior. Loaded metadata is
  validated for same object name, exact `ENHO/XHH` type, package assignment, and
  the stable description required by the serializer.
- Represent only direct `R3TR/ENHO` rows with explicit `ENHO/XHH` transport
  subtype evidence as inexact active-head metadata snapshots. Rows without
  subtype evidence, contradictory evidence, non-direct rows, and deleted rows
  remain fail-closed typed unsupported entries.
- Materialize proven snapshots in head-mode abapGit flow checkout as minimal
  `.enho.xml` metadata. The payload contains only format fields supported by
  typed evidence; BAdI implementation rows, filters, hook/source enhancement
  data, and raw ADT XML are never fabricated. `.adt` remains provenance/index/
  ownership/caveat metadata only.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: adds subtype-proven direct `R3TR/ENHO` objects
  to the explicit metadata-only snapshot policy while retaining fail-closed
  semantics for unsupported or evidence-missing cases.
- `adt-flow-checkout`: materializes scoped ENHO/XHH metadata snapshots in head
  mode while preserving fail-closed base semantics and caveat visibility.

## Impact

- **Affected packages**: `adt-contracts`, `adt-client`, `adk`,
  `adt-plugin-abapgit`, `adt-flow`, and focused tests. Existing SAP schema and
  fixture evidence is reused; downloaded XSD files are not edited.
- **Out of scope**: `ENHO/XHB`, hook implementations, class/interface/source
  enhancements, BAdI implementation/filter payload expansion, create/write/
  import/activation changes, deletion tombstones, exact version history, and
  every other object type.
- **Compatibility**: additive read-only coverage only. Existing AdkBadi write
  methods remain available; exact source-component semantics and ordinary
  unsupported-object behavior are unchanged.
