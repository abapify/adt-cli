# Design

## Decision: explicit typed actions, not generic certificate dispatch

The facade exposes two explicit actions rather than a coarse `certificates`
action with an `operation` subfield or generic `operation`/`parameters` input.
This keeps the public schema, validation allowlists, write-safety bindings,
destination operation classification, benchmark projection, and test evidence
exact and statically inspectable. Action names are never used as dynamic
function or endpoint keys; dispatch remains an explicit `switch` over typed
action names.

## Shared operation seam

The fine-grained tools embedded small STRUST read behaviors directly. The
implementation moves those exact behaviors into `certificate-operations.ts`
and makes both the fine-grained tools and facade actions thin adapters. This is
the smallest compatibility-preserving seam: it does not move behavior into a
new service package, does not alter endpoint contracts, and does not introduce
a runtime dependency cycle.

## Facade-only validation hardening

Fine-grained `list_certs` exposes `context` and `applic` as ordinary required
strings in its own schema. The facade uses one flat strict input schema, so
those fields cannot be transport-schema-required only for `certificates_list`.
Action-specific validation therefore requires non-empty strings before client
resolution. This is stricter in validation ordering/explicitness and rejects an
empty string earlier than the fine-grained compatibility schema; it does not
change behavior for inputs valid under the documented facade contract.

`certificates_list_pses` accepts routing fields only. `context`, `applic`,
certificate mutation fields such as `pem` and `certId`, cross-action FLP or
system/discovery fields, raw URI fields, and unknown fields are rejected. The
facade never silently strips irrelevant input.

## Evidence boundary

No live SAP/BTP system is available or claimed. Behavioral evidence comes from
unit/static registration tests, CLI parity tests, and the existing in-process
mock STRUST routes/fixtures, including facade-vs-fine-grained JSON equality and
mock request-path evidence for `/sap/bc/adt/system/security/pses` and
`/sap/bc/adt/system/security/pses/SSLC/DFAULT/certificates`.

The STRUST fixtures are explicitly TODO-synthetic because sapcli drives STRUST
through RFC rather than ADT and no real ADT capture was available. They are
weaker evidence than ordinary sanitized SAP fixtures: they exercise transport
and adapter parity but do not prove real ADT response-shape compatibility.
