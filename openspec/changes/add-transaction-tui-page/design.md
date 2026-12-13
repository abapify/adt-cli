# Design — Transaction TUI page with service-verified evidence

## Evidence checked in this checkout

- `packages/adt-client/src/services/transactions.ts` exposes discovery-mediated `TransactionsService.getWithSource()`. It reads blue metadata and `/source/main` in parallel, validates AFF v1, and calls the fail-closed consistency verifier before returning both parsed snapshots.
- `packages/adt-contracts/src/adt/transactions/index.ts` defines the narrow AFF v1 shape. The schema validates all five family enum values, but target detail objects are modeled only for `dialogTransaction` and `reportTransaction`; OO, parameter, and variant family details are outside the narrow typed contract.
- The manual AFF validator is a narrow forward-compatible contract check, not a complete upstream `tran-v1.json` constraint validator. Upstream lengths, numeric dynpro patterns, required conditional fields, and additional-properties boundaries are tracked separately in `adt-6c4o`; this change must therefore claim only the narrow validated contract, not full official AFF schema validation.
- Transaction object metadata is the shared `blueSource` envelope. AFF business fields are not present in that XML envelope; they exist only in `/source/main` JSON.
- Eclipse plugin evidence in `com.sap.adt.genericobjecttypes` declares workbench type `TRAN/T` and exact Atom discovery category `http://www.sap.com/wbobj/trant` / `trant`. It does not make the static TUI projection `/sap/bc/adt/transactions` canonical proof of the server collection path.
- `packages/adt-tui/src/lib/object-endpoints.ts` explicitly describes endpoint rows as a read-only projection rather than typed semantic support. The existing `TRAN` row therefore remains useful for generic titles but cannot define typed coverage by itself.
- `NavigationProvider` performs one generic `FetchFn` GET, `parseResponse` parses only that body, `selectPageResult` is synchronous, and `FetchFn` returns body text without response headers. The TUI cannot independently verify source-response ETag consistency through this abstraction.
- `packages/adt-tui/package.json` already declares `@abapify/adt-client` as a peer dependency, but the current TUI does not consume service objects. The CLI REPL constructs both the generic fetch and the real v2 client, making it the smallest integration point for a service-backed read port.

## Design comparison

### (a) Metadata-only typed page — rejected as incomplete

A typed blueSource metadata page is simple and synchronous. It could render object identity, lifecycle fields, package, and declared links. However, it cannot render transaction family, dialog/report target fields, or UI attributes because those are AFF fields in `/source/main` JSON. It would therefore miss the central product truth of this bead and could encourage the false impression that metadata is the complete transaction representation.

### (b) Separate typed metadata page plus typed `/source/main` page — rejected as the primary design

A metadata page and an independent AFF JSON source page would be individually truthful, but they would not form one object page and could not truthfully claim that the metadata and AFF bodies belong to consistent snapshots. The consistency contract deliberately requires cross-evidence from the metadata source link and the source response header. Split rendering also leaves users to correlate two separate pages manually.

### (c) Narrow optional service-backed enrichment seam — chosen

The TUI host API gains an optional `readVerifiedTransaction` port typed as returning `unknown`; the TUI validates that boundary at runtime instead of trusting host-provided static types. The CLI REPL wires it directly to `client.services.transactions.getWithSource()`. This is truthful because that service performs discovery resolution, AFF validation, source-link validation, and fail-closed ETag consistency verification internally. The seam is narrow: it applies only when the current raw response looks like a `TRAN/T` blueSource object and the service result can be matched back to the navigated object URL. All other object types and all consumers without the port keep the existing synchronous generic behavior.

The navigation flow remains:

1. perform the existing raw GET exactly as before;
2. parse it exactly as before;
3. if no transaction port exists, finish with the ordinary entry;
4. if the raw payload is not a plausible canonical transaction metadata document, finish with the ordinary entry;
5. otherwise call the transaction port using the metadata object-name hint, bounded so a permanently pending enrichment read cannot block the already available raw navigation result;
6. accept the result only when it completes within that bound and its discovery-mediated canonical `objectUri` identifies the same object resource as the navigated URL and its metadata carries the necessary exact source-relation link shape (non-empty href plus ETag evidence) that a real `getWithSource()` consistency-verified result must have;
7. store that verified service result as optional navigation-entry evidence for synchronous page selection.

The initial metadata payload supplies only an untrusted hint. It is never rendered as verified AFF evidence. If the service read throws for discovery, AFF, consistency, network, or shape reasons, the helper returns no evidence and central selection falls back generically. This deliberately converts unverifiable or inconsistent evidence into the raw generic boundary rather than rendering partial typed trust.

This design causes extra reads for a transaction object (the normal navigation GET plus the service metadata/source GETs). That cost is accepted because replacing the normal GET or rewriting the navigation architecture would be broader and because independent raw access remains useful as the fallback representation.

### (d) Explicit generic fallback — retained as a boundary, not sufficient alone

Generic fallback is the correct behavior whenever verified evidence is unavailable, but using it for every transaction would not implement the bead. It remains the fail-closed boundary rather than a pretend success state.

## Activation and URL identity rules

Typed activation is evidence-based rather than filesystem-route based because discovery owns the collection href. A generated static route would falsely canonize the projection row and still could not cover an arbitrary discovered collection. The existing generated route manifest therefore does not change.

The seam uses these rules:

- the current response must be XML whose root local name is `blueSource`, whose root prefix is bound to `http://www.sap.com/wbobj/blue`, and whose ADT core attributes provide a nonblank name and exact type `TRAN/T`; namespace-prefixed attributes are resolved by namespace URI/local name rather than by selecting the first declared alias, so an unused alias for the same URI cannot suppress activation;
- the current URL must have no query or fragment because query-selected representations cannot be equated with the service's canonical object GET;
- the last raw path segment is not assumed by itself to be an object name; the service result is authoritative;
- percent-encoded object segments are compared as exactly one raw segment. `%2F` inside a namespace object name is decoded only after segment splitting, so it cannot become extra path structure;
- fixed collection path segments must match the service-returned canonical object URI exactly, while the final object segment is compared case-insensitively after percent-decoding because the contract canonicalizes object names to lowercase path segments;
- malformed percent escapes, mismatched path segment counts, subresource paths such as `/source/main`, validation/control endpoints, and any mismatch with the service `objectUri` produce no evidence;
- a transaction literally named `SOURCE`, `VALIDATION`, or another control-like word remains valid only when the complete service object URI matches the object URL itself. A path that continues into `source/main` or another control segment cannot match and falls back.

## Rendering contract

The typed page renders only the service-returned metadata and AFF objects. It does not merge them into the raw response or mutate either payload.

For `dialogTransaction` and `reportTransaction`, rendered AFF rows are limited to validated modeled fields:

- AFF description, original language, and optional AFF ABAP language version;
- transaction family and optional lock state;
- dialog program name/dynpro/maintenance mode or report name/dynpro/variant;
- modeled UI attributes when present.

OO, parameter, and variant transactions fall back generically in this slice. The enum is schema-known, but their family-specific business fields are not modeled in the narrow contract; rendering a page full of metadata plus a bare enum would overstate family support. This is a conscious coverage boundary, not evidence that those families are invalid.

Blue metadata rows reuse the shared read-only metadata/window patterns. Package and hypermedia links are derived from the service metadata `blueSource.link` and `packageRef`; the existing object-relative/collection-relative `resolveAdtHref` helper remains the single resolution mechanism. No `source/main` item is invented when metadata does not declare it, because the successful consistency contract requires a source link. Raw-body fallback remains the existing `[o]` action over the originally navigated response.

Detail rows use stable identity-derived non-index keys and the shared adaptive bounded window when present. The small fixed field set does not require a new collection format.

## Trust language

The page may say that metadata and AFF were read through the service-backed consistency-checked path. It must not claim transactional atomicity, locking, activation state beyond the metadata fields, live SAP validation in tests, or support for all five transaction families. Consumers embedding the TUI are responsible for wiring the port to `TransactionsService.getWithSource()` or an equally verified implementation; if they do not, the TUI renders generically rather than claiming unobserved verification.

## CLI integration

The CLI REPL creates one v2 client and passes:

- the existing body-only generic fetch for normal hypermedia navigation; and
- the bound `client.services.transactions.getWithSource` method as `readVerifiedTransaction`.

No destination, authentication, session, CSRF, lock, or write behavior changes. The TUI remains body-only for every other endpoint.

## Test plan

Red-before coverage is required for:

- service-enriched dialog and report rendering, including metadata, AFF target fields, UI attributes, links, and consistency language that does not claim atomicity;
- absence of the port, service/port failures, and an enrichment read exceeding its bounded wait producing generic fallback rather than partial typed rendering, while evidence completing within the bound still activates;
- OO/parameter/variant fallback even when AFF is otherwise valid; the parameter case must use the exact upstream `SAP/abap-file-formats` TRAN v1 example copied into the centralized fixture package as authoritative AFF shape evidence (not live SAP capture evidence);
- malformed XML/JSON, wrong blue root/type/name, missing required AFF fields, and invalid enum values;
- slash-bearing namespace object names encoded as `%2F` in one segment;
- control/subresource URLs not being mistaken for object names, while control-like object names remain possible only on exact object URI match;
- uppercase/lowercase percent-encoding-equivalent object paths and rejection of query/fragment mismatch;
- selection behavior without adding a generated static route;
- adaptive bounded rows/stable keys where the typed detail row set is windowed;
- CLI wiring type/behavior with a mocked client service, without live SAP.

Metadata XML plus dialog/report AFF examples remain synthetic, explicitly labeled schema-shaped evidence because no live SAP capture is available and the upstream AFF repository currently ships only the parameter-transaction example. No test may present those examples as live interoperability proof.

## Non-goals

- No static generated transaction filesystem route.
- No broad async page framework conversion.
- No raw parallel HTTP implementation in the TUI.
- No weakening of `getWithSource()` fail-closed consistency semantics.
- No OO/parameter/variant business-field invention.
- No live SAP claims.
