# Design: truthful transaction snapshot consistency evidence

## Evidence checked in this checkout

- `packages/adt-client/src/services/transactions.ts` currently launches `transactions.get(params)` and `transactions.getSource(params)` independently in `Promise.all` and validates only the AFF body shape. No response header is available to the service because speci contract methods return only parsed bodies.
- `packages/adt-client/src/adapter.ts` materializes `{ contentType, rawText }` from the network phase and returns only parsed/plugin-transformed data. Response headers are otherwise dropped at the contract boundary. `SessionManager`'s mutable URL-keyed ETag cache is shared, stale/racy, and write-concurrency state; it is not response-scoped proof for these reads.
- Independent bytecode verification with `javap -classpath packages/adt-schemas/.cache/2026-12/plugins/com.sap.adt.blues.core_3.62.1.jar -c -p com.sap.adt.blues.core.semanticfs.BlueSourceContentProvider` shows:
  - `getSourceLink` iterates `IAdtObject.getLinks()` and returns the first link for which the constant `http://www.sap.com/adt/relations/source` `.equals(link.getRel())` is true;
  - `determineEtagForSourceFile` invokes `getSourceLink` and returns that link's `getEtag()` when present.
- Generated `blueSource` types expose `blueSource.link[]` entries with required `href` and optional `etag`. Generated files are not edited.
- Additional bytecode verification in `com.sap.adt.tools.filesystem_3.62.1.jar` shows `AdtContentProvider#determineEtag` reads the raw `ETag` response header and `isEtagHasChanged` compares it with the metadata token using `String.equals`. Real response-shaped fixtures such as `packages/adt-fixtures/src/fixtures/programs/program.xml` carry bare timestamp-like metadata tokens (for example `202501011200000001`), not RFC-quoted entity-tags. This evidence requires the narrow SAP-opaque-token adjustment described below.
- Existing ADT hypermedia evidence includes object-relative `source/main`, `./source/main`, collection-relative `./<object>/source/main`, and server-relative absolute forms. The TUI owns a broader navigation resolver in `packages/adt-tui/src/lib/resolve-href.ts`; copying that dependency into adt-client would invert the package direction. Extracting a general hypermedia package is broader than this correctness slice, so this change implements narrow transaction-specific validation and leaves general extraction as a boundary concern.

## Design comparison

### (a) AsyncLocalStorage response-evidence capture in adt-client — chosen

A small internal capture scope is already consistent with the client's execution-scoped cancellation mechanism. The service wraps only the source contract read in a capture scope because the metadata evidence already travels in the parsed metadata body; capturing a metadata response ETag would be unnecessary. The adapter, at the single point where the final successful non-SAML network response has been materialized, records only:

- that a response was captured; and
- the raw `etag` header value, or `null` when absent.

No status, URL, body, cookie, authorization, or unrelated headers are captured. `null` inside a capture is distinguishable from no capture at all. AsyncLocalStorage gives concurrent invocations independent stores, so parallel metadata/source reads and unrelated concurrent operations cannot overwrite one another.

The first adapter request entering a capture scope claims it before pre-dispatch hooks run. Only the terminal response correlated to that claim can record evidence. Nested ADT requests made by pre-dispatch hooks or awaited response plugins therefore cannot replace the source response evidence, while SAML/transient retries inside the claiming logical request retain the same claim.

This is the smallest truthful design because it changes no contract definitions, no public parsed-body return types, and no speci API. Its known limitation is intentional: evidence capture works only when contract calls execute through this adapter implementation. A mocked or foreign adapter produces no capture and `getWithSource()` fails closed rather than fabricating trust.

### (b) Explicit speci/adapter response-metadata redesign — rejected for this slice

Returning `{ body, headers }` or adding response metadata to every contract method would make evidence explicit, but it is a broad speci/adt-contracts public API redesign. It would touch generated clients, type inference, plugins, and downstream consumers merely to serve one transaction read. The prompt explicitly excludes broad contract-framework redesign. A narrow contract-method-specific envelope is not expressible without changing parsed-body behavior, so this alternative is inferior here.

### (c) Bypassing contracts with raw fetches — rejected

Raw fetches could expose headers directly, but they would duplicate URL construction, Accept headers, response parsing, schema validation, hook behavior, cancellation, retry, and session semantics already owned by the contract/adapter path. They would also weaken the contract-driven architecture and increase the chance of protocol drift. Raw fetch remains an escape hatch, not the truthful service implementation.

## Consistency contract

For `getWithSource(name)`:

1. Resolve and validate discovery evidence exactly as before.
2. Start metadata and source GETs in parallel. Do not serialize them: serialization would only create the illusion of atomicity.
3. Require both calls to complete successfully and require a capture object for the final successful source response. No metadata response header capture is required because the parsed metadata body itself carries the source-link evidence.
4. Validate the AFF shape before publishing it. Existing AFF validation failures remain AFF failures.
5. From the parsed metadata body, inspect `blueSource.link` in array order and select the first entry whose `rel` exactly equals `http://www.sap.com/adt/relations/source` (case-sensitive exact equality, matching the Eclipse `.equals` evidence). Later exact links do not override the first; links with similar but non-exact relations are ignored.
6. Require that link to have a usable non-empty SAP opaque ETag token and href.
7. Require the href to resolve to the exact expected transaction source object resource path derived from the validated discovery collection and encoded lowercase object name: `<objectUri>/source/main`.
8. Require the source response capture to contain a usable non-empty SAP opaque ETag token.
9. Compare the tokens exactly. Equality is consistency evidence only.

The link `type` is deliberately not used for selection because the verified Eclipse implementation ignores it and selects only the first exact relation. This inherits a representation-negotiation ambiguity: HTTP entity-tags are representation-specific, while the source request pins `Accept: application/json` and SAP may use the same source href for multiple representations. The href requirement and exact-token comparison therefore remain a narrow SAP/Eclipse-evidenced consistency token, not a general HTTP representation validator; contradictory or missing evidence still fails closed.

Initial RFC 7232 entity-tag parsing was rejected after checking repository and bytecode evidence. Real ADT metadata fixtures carry bare timestamp-like link tokens such as `202501011200000001`, and `AdtContentProvider#determineEtag`/`isEtagHasChanged` compare the raw `ETag` response header string with the raw metadata link token using `String.equals`. Requiring RFC quoted form would therefore make the evidenced SAP protocol impossible. The narrow adjustment is SAP-opaque-token comparison: reject empty tokens, whitespace/control characters, and comma/list ambiguity, then compare the remaining metadata and header strings exactly. This intentionally preserves Eclipse's raw-token semantics rather than inventing a standards normalization SAP does not evidence.

Independent bytecode verification also shows an important divergence: when metadata-link or response-header evidence is absent, Eclipse can simulate tags from precise timestamps for cache heuristics. That fallback is deliberately **not** implemented here. A timestamp-simulated cache token is not proof that two independent GETs observed the same snapshot, so this consistency boundary fails closed instead of converting a heuristic into evidence.

The exact two-segment href `./source/main` (including percent-encoded equivalents) is deterministically object-relative. Only longer `./<object>/source/main` forms are considered collection-relative. This prevents an object literally named `SOURCE` from making collection-relative detection swallow the valid object-relative form. Slash-bearing namespace object names remain valid because `%2F` is data inside one encoded object segment; resolution splits raw segments before percent-decoding rather than treating that decoded slash as traversal.

## Href validation and resolution

The href policy is deliberately narrower than general ADT navigation:

- accepted absolute form: a server-relative path beginning `/sap/bc/adt/`;
- accepted object-relative forms: `source/main` and `./source/main` relative to the metadata object resource, treating the object resource as the resource root even without a trailing slash (ADT object-relative semantics evidenced in the repository);
- accepted collection-relative form: `./<object>/source/main`, where `<object>` is the same object segment after percent-decoding and case-insensitive comparison; this avoids duplicating the object segment;
- equivalent percent-encoding is compared semantically by decoding path segments before comparison. The fixed collection segments must match exactly; the object segment comparison is case-insensitive because the contract canonicalizes object names to lowercase URI segments while SAP hypermedia may preserve object-name case. Internal empty path segments are preserved rather than silently deleted, so href identity cannot collapse `//` to a different single-slash path; trailing empty segments remain malformed;
- rejected as malformed/unsafe: empty or non-string values, schemes, network-path references, whitespace/control characters, backslashes, query or fragment components, malformed percent escapes, decoded dot segments, and resolution failures;
- rejected as contradictory: a well-formed safe href whose resolved path is not the expected `/source/main` object resource.

No TUI import is introduced. No attempt is made to support arbitrary navigation relationships in adt-client.

## Response capture and retry semantics

The capture hook is invoked only after:

- HTTP status is successful;
- automatic transient retry classification has completed and the response is terminal-successful rather than an intermediate 429/503;
- the body has been read; and
- the SAML HTML challenge check has rejected intermediate authentication bodies.

SAML re-authentication recursively continues the same logical request inside the network phase. Because intermediate SAML responses return through the retry path rather than the success return, they are never captured; the final non-SAML successful response is captured. The single automatic typed-read retry budget is unchanged.

The capture API is internal to adt-client. It is not a general response-header API and must not grow into one without a separate design.

## Error taxonomy

`TransactionConsistencyError` is a typed service error with both a broad `kind` and exact `code`.

Kinds and representative codes:

- `missing-evidence`: no response capture, absent source response ETag, malformed/unusable source response ETag, no exact source relation link, missing link href/etag, or malformed/unusable link etag;
- `invalid-source-link`: malformed/unsafe href evidence or a safe href that contradicts the expected transaction source resource;
- `snapshot-mismatch`: both entity-tags are valid and usable but differ.

Exact codes are stable test/service surface and are exported with the service error type. Existing `TransactionUnsupportedError` discovery/name failures and `TransactionAffValidationError` shape failures are not folded into this taxonomy.

## Atomicity boundary

Two independent GETs cannot prove transactional atomicity. Even when the two entity-tags are equal, the server may have changed and restored content between requests (ABA), the metadata document may have been generated before or after a source mutation, or an intermediary may have affected one response. This mechanism is therefore **snapshot consistency evidence**, not a distributed transaction, lock, isolation guarantee, activation/read atomicity proof, or protection against every race. It is a fail-closed trust boundary: absent/contradictory evidence prevents silently mixing snapshots; equal evidence is the best narrow static-protocol signal available without changing the ADT read protocol.

## Test plan

Red-before regression coverage is required for:

- matching evidence across accepted object-relative, `./source/main`, collection-relative, and server-relative href forms;
- first exact source-relation ordering semantics, including non-exact relations and duplicate exact relations;
- mismatched valid ETags;
- absent or malformed source response ETag;
- missing exact relation, missing href, missing link etag, and malformed link etag;
- external/network-path/malformed/traversal/query/fragment/backslash hrefs and wrong-target hrefs;
- concurrent service reads and adapter capture scopes whose evidence cannot cross-contaminate, including a pre-dispatch hook or awaited response plugin issuing an auxiliary ADT request;
- malformed metadata envelopes yielding typed missing-link evidence rather than `TypeError`;
- internal empty discovery path segments, extra slashes after `./`, and C1 control characters in entity-tag evidence;
- capture corresponding to the final successful response after an automatic transient retry and after SAML re-authentication;
- preservation of existing discovery and AFF validation failures.

## Non-goals

- No writes, locking, activation, or transaction TUI rendering.
- No broad speci/ts-xsd response-envelope redesign.
- No general hypermedia resolver extraction.
- No live SAP claims.
- No claim of true transactional atomicity.
