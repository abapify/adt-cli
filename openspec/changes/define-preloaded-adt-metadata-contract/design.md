# Design: Preloaded ADT metadata contract

## Context

`AdkFactory.getWithData()` deliberately keeps its existing mechanics: it passes
the supplied record directly to the registered object constructor. That
mechanism serves two different input families:

1. schema-driven constructor data for objects such as CLAS/INTF/FUGR;
2. lightweight hybrid constructor input for CDS/RAP/ENHO models.

For lightweight models, the second family itself contains two shapes that must
not be conflated:

- an ADT metadata response envelope, for example `ddlSource`, `blueSource`,
  `serviceBinding`, or `enhancementImplementation`;
- a flat abapGit XML mapping or AFF JSON projection.

The flat projection is useful for deserialization, but it is not a validated
ADT metadata document. Treating it as `metadataSnapshot()`/`dataSync` makes
partial format data indistinguishable from loaded SAP metadata.

## Decision

Use one shared structural classifier, `preloadedAdtMetadataEnvelope()`, for
lightweight hybrid models. A constructor record is loaded ADT metadata only
when all of the following hold:

- exactly one accepted family envelope key carries a plain-object document;
- the inner document is non-empty and carries the schema-required core
  `adtcore` object identity evidence `name` and `type`;
- the type matches the target family's evidence-backed accepted ADT type when
  the model owns that knowledge;
- a top-level constructor `name`, if present, agrees with the inner document
  name case-insensitively.

Invalid envelope evidence fails loudly. Input with no recognized object-valued
envelope is not an error: it is a flat deserialization projection. Lightweight
models retain that projection only for deserialization-facing convenience
getters that already expose constructor metadata. It is never copied into the
typed loaded-metadata state consumed by `metadataSnapshot()` or `dataSync`.

`AdkBadi` applies the shared envelope classification first and then reuses the
same exact ENHO/XHH validation as its metadata `load()` path, including same
object-name and package-assignment evidence. This keeps constructor preloading
and server loading on one validation implementation rather than creating a
separate ENHO-only contract.

## Compatibility

Schema-driven `AdkObject` constructor behavior is unchanged. The factory still
passes the original record to constructors; no broad deserialization rewrite or
new factory mode is introduced.

For lightweight CDS/RAP models, constructor flat projections keep their
metadata-facing getter behavior where that behavior already existed. Families
whose constructors previously ignored flat metadata beyond object identity
continue to ignore it; this change does not introduce new projection behavior
for them. The deliberate behavioral correction is narrow: flat projections no
longer claim to be loaded typed metadata. Validated ADT envelopes now hydrate
consistently across the lightweight families that expose the loaded-metadata
contract.

## Alternatives considered

- **Keep wrapping every flat record in the family envelope.** Rejected: it
  preserves convenient getters but falsely marks partial deserialization input
  as validated loaded metadata.
- **Treat any flat record with `name` and `type` as loaded metadata.** Rejected:
  abapGit/AFF projections can also carry those fields, so shape alone cannot
  separate the two input families without the envelope boundary.
- **Change `getWithData()` dispatch globally.** Rejected: schema-driven object
  constructors rely on the existing direct-record behavior, and the contract
  question belongs to lightweight model hydration rather than factory plumbing.
