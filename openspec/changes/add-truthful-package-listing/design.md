## Context

`adt-services` already depends on `adk`, while `adk` must not depend on
`adt-services`; importing the existing service helper directly from ADK would
create a package dependency cycle. The bounded quickSearch implementation is
package-domain logic and uses only the typed ADT client, so the least invasive
ownership boundary is to move that implementation into `adk` and re-export it
from `adt-services` for existing consumers.

quickSearch with `packageName` is hierarchical and has no total-count or
truncation field. The existing bounded helper requests `limit + 1` rows and
classifies evidence as:

- `truncated` when rows surviving the local direct-package/object filter exceed
  the display limit;
- `unknown` when the raw bounded response consumed probe rows in a way that
  post-filtering cannot disprove overflow;
- `complete` when the one-extra-row probe shows no overflow evidence.

`complete` still means "complete within the probe evidence", not an exact
backend total. `totalCount` remains `null` and `totalCountAvailable` remains
`false`.

## Decisions

### Additive ADK API

`AdkPackage` gains four metadata-preserving methods:

- `listObjects(options?)` — direct non-package objects;
- `listSubpackages(options?)` — direct subpackages;
- `listAllSubpackages(options?)` — recursive subpackages with aggregate
  evidence;
- `listAllObjects(options?)` — recursive objects with aggregate evidence.

The existing `getObjects()`, `getSubpackages()`, and `getAllObjects()` methods
remain public bare-array compatibility methods. They delegate to the metadata
methods and discard metadata. For the default limit they share the same lazy
cache entries, so mixing legacy and metadata-preserving calls does not repeat
SAP I/O or change error propagation.

`AbapPackage` remains unchanged. Making the new methods required on that
interface would break third-party implementers; the additive contract is exposed
on the exported concrete `AdkPackage` type instead.

### Explicit missing-packageName policy

`listPackageObjectsBounded` accepts an additive
`missingPackageName: 'include' | 'exclude'` option. The default is `include`,
preserving the lenient MCP-facing behavior merged in PR #544: references with
no `packageName` survive local filtering because the server-side package query
is treated as the package evidence.

ADK direct object listing passes `missingPackageName: 'exclude'`, preserving
its legacy strict filter (`ref.packageName` must equal the package). It also
passes the explicit object-name requirement so rows too incomplete to
materialize as `AbapObject` are filtered before the display limit rather than
consuming returned-row slots. The service-layer default remains lenient and
unchanged. These are explicit validated contracts, not adapter-specific hacks.

Direct subpackage discovery intentionally does not require `packageName` on
quickSearch rows, matching legacy `getSubpackages()` behavior. Directness is
proven by loading candidate packages and comparing `superPackage.name`.

### Direct subpackage evidence

A subpackage candidate query asks quickSearch for `DEVC` rows with
`objectType: 'DEVC'` and the same bounded probe. Because quickSearch is
hierarchical, candidates are loaded so direct children can be identified. All
returned probe-window candidates are inspected before applying the display
limit to direct children:

- if direct children exceed the limit, evidence is `truncated`;
- otherwise, if the raw bounded response filled the probe window, evidence is
  `unknown` because omitted hierarchical candidates might have been direct
  children;
- otherwise evidence is `complete`.

The metadata reuses the shared listing fields and adds direct-subpackage
scope/candidate counts so returned rows are not confused with hierarchical
candidate rows. For this direct-child listing, `filteredResultCount` is the
proven direct-candidate count before applying the display limit; hierarchical
probe candidates remain visible separately as
`directSubpackages.candidateCount`.

Rows beyond the display limit are loaded only to classify evidence. A failed
lookup for such an extra row therefore does not reject the verified legacy
window; because the raw probe window was exhausted, evidence remains `unknown`
unless already-successful direct candidates prove truncation. A failed lookup
inside the display limit still rejects the listing, preserving legacy error
behavior. Candidate metadata lookups and recursive per-package probes use
bounded concurrency through the shared ordered mapper rather than one
simultaneous request per probe row or tree node; otherwise a full default probe
or broad package tree could fan out into roughly one thousand SAP GETs.

### Recursive aggregate evidence

`listAllSubpackages(options?)` owns recursive package-tree discovery using the
metadata-preserving direct subpackage method. It returns the discovered rows
plus per-package discovery evidence, so CLI code does not duplicate traversal
or aggregation semantics. `listAllObjects(options?)` reuses that traversal,
then queries direct objects for the root and discovered packages. It
deduplicates objects by `type:name`, as the legacy method did, but does not
call the result an exact total. Its metadata contains the aggregate
returned-row count, per-package object listings, per-package
subpackage-discovery listings, and counts of complete, truncated, and unknown
listings.

Aggregate completeness is conservative:

- `truncated` if any contributing listing is truncated;
- otherwise `unknown` if any contributing listing is unknown;
- otherwise `complete`.

When both truncated and unknown evidence exist, the individual per-package
entries and counts preserve that distinction even though the single aggregate
classification is `truncated`.

### CLI presentation

`adt package list` and `adt get package --objects` use the additive ADK API.
Human headings label values as returned rows and include completeness evidence
(for example, `Objects (20 returned rows; completeness: unknown)`). Counts in
type groups are also labelled as returned rows. JSON output is additively
extended with structured `objectListing` and, where applicable,
`subpackageListing` / recursive aggregate metadata. Queried `objects` and
`subpackages` arrays remain present; subpackage JSON rows are normalized through
their public `name` plus available `type`, `description`, and `uri` fields
rather than serializing `AdkPackage` class internals. `--subpackages-only`
omits `objects` and `objectListing` rather than serializing an unqueried empty
array as evidence.

Recursive CLI listing uses the ADK recursive aggregate rather than inventing an
exact total. If callers use `--subpackages-only`, subpackage output is still
labelled with the aggregate evidence collected during traversal.

### Limit validation

The default display limit remains 1000. Limits must be positive safe integers
smaller than `Number.MAX_SAFE_INTEGER`; validation happens before any SAP I/O.
Package names must also be non-empty/non-whitespace so a wildcard query cannot
silently become an unscoped repository search. The implementation never omits
`maxResults` or requests an unbounded quickSearch.

## Risks / Trade-offs

- Moving the helper implementation into ADK is a package-layer compromise
  forced by the existing dependency direction. `adt-services` keeps its public
  re-export, so consumers do not need to change imports.
- Direct subpackage evidence is necessarily weaker than direct object evidence
  because quickSearch is hierarchical and directness requires loading package
  metadata. The explicit candidate metadata prevents this from being hidden.
- Recursive output remains bounded per package. It is truthful returned-row
  evidence, not exhaustive package contents.
