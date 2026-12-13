# Add truthful transaction snapshot consistency evidence

## Why

`TransactionsService.getWithSource()` currently starts independent parallel GETs for the transaction metadata document and `/source/main`, then validates only the AFF JSON shape. Nothing proves that the two responses describe the same server-side object snapshot. Returning them as one result can silently mix versions.

Static Eclipse evidence independently verified in this checkout shows that `com.sap.adt.blues.core.semanticfs.BlueSourceContentProvider#getSourceLink` scans metadata links and returns the **first** link whose `rel` exactly equals `http://www.sap.com/adt/relations/source`; `determineEtagForSourceFile` returns that link's `etag`. This is strong upstream evidence that the first exact source-relation link ETag is the intended consistency token. It is not live SAP validation and it is not transactional-atomicity proof.

## What changes

- Add a narrow response-scoped evidence-capture seam inside `@abapify/adt-client` using `AsyncLocalStorage`. The adapter records only the final successful response's `etag` header and the fact that capture occurred. It does not record credentials, cookies, bodies, or unrelated sensitive headers. Automatic transient retries and SAML re-authentication intermediates are not captured; only the terminal non-SAML successful response is.
- Update `TransactionsService.getWithSource()` so metadata and source reads remain parallel, with only the source read wrapped in an isolated evidence scope because the metadata evidence already travels in the parsed body. Consistency evidence is verified before the combined result is returned. The reads are not serialized to imitate atomicity.
- Select the first metadata `atom:link` whose `rel` exactly equals `http://www.sap.com/adt/relations/source`, matching Eclipse bytecode behavior. Require a usable non-empty SAP opaque ETag token on that link, a safe href resolving to the transaction's `/source/main` object resource, and a usable non-empty ETag token header on the source response. Repository fixture and bytecode evidence shows bare timestamp-like tokens compared as exact strings; RFC-only quoted entity-tag parsing would contradict that evidence.
- Validate source-link hrefs using the narrow ADT forms evidenced in this repository: server-relative absolute paths, object-relative `source/main` or `./source/main`, and collection-relative `./<object>/source/main`. Reject external URLs, network-path references, malformed percent-encoding, whitespace/control characters, backslashes, query/fragment components, traversal segments, and hrefs that resolve to a different resource. This validation is transaction-specific; the broader TUI href resolver is not imported into adt-client.
- Fail closed with typed consistency errors that distinguish missing/unverified evidence, malformed/unsafe source-link evidence, and valid-but-mismatched snapshots. Existing discovery and AFF validation errors remain unchanged.
- Document explicitly that two independent GETs cannot prove transactional atomicity. Equal ETags are consistency evidence only; they do not prove a distributed transaction and cannot exclude every ABA race.

## Impact

- **Affected packages**: `packages/adt-client` only. Contract definitions and public parsed-body behavior remain unchanged.
- **Compatibility**: `getWithSource()` becomes fail-closed when snapshot evidence is absent or contradictory. Callers that bypass the real adapter no longer receive unverifiable combined snapshots.
- **Security/trust boundary**: captured evidence is response-scoped and minimal. External hrefs or malformed links cannot redirect validation semantics. No writes, locking, activation, transaction TUI rendering, or broad speci/ts-xsd redesign is included.
- **Evidence boundary**: static Eclipse bytecode evidence, generated-schema shape, fixtures/mocked fetch responses, and local tests only. No live SAP validation is claimed.
- **Rollback**: remove the service verification and response-evidence capture seam; contract parsed-body behavior is unaffected.
