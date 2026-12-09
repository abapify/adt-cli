# Design

## Decision: explicit typed actions, not generic FLP dispatch

The facade exposes four explicit actions rather than a coarse `flp` action with
an `operation` subfield or generic `operation`/`parameters` input. This keeps
the public schema, validation allowlists, write-safety bindings, destination
operation classification, benchmark projection, and test evidence exact and
statically inspectable. Action names are never used as dynamic function or
endpoint keys; dispatch remains an explicit `switch` over typed action names.

## Shared operation seam

The fine-grained tools historically embedded small FLP behaviors directly. The
implementation moves those exact behaviors into `flp-operations.ts` and makes
both the fine-grained tools and facade actions thin adapters. This is the
smallest compatibility-preserving seam: it does not move behavior into a new
service package, does not alter endpoint contracts, and does not introduce a
runtime dependency cycle.

## Facade-only validation hardening

Fine-grained `list_flp_tiles` uses a truthiness check for compatibility, so an
empty-string `catalogId` is treated as absent and broadens the query. The facade
rejects empty strings before execution because broadening by accident is not a
truthful explicit administration contract. Fine-grained behavior is unchanged.

Fine-grained `get_flp_tile` relies on its public required string schema. The
facade union schema cannot make `tileId` required for only one action at the
outer transport schema layer, so action-specific validation requires a
non-empty string before client resolution. This is stricter only in facade
validation ordering/explicitness and does not change valid-input behavior.

## Evidence boundary

No live SAP/BTP system is available or claimed. Behavioral evidence comes from
unit/static registration tests and the existing in-process mock FLP Page
Builder routes/fixtures, including facade-vs-fine-grained JSON equality and
mock request-path evidence for catalog-scoped tile listing.
