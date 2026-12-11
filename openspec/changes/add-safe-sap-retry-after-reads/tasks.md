# Tasks

- [x] 1. Implement and export the pure bounded `Retry-After` parser in adt-client with injectable clock and provenance.
- [x] 2. Unify explicit `readTextBounded` retry delay handling on the parser for HTTP 429 and 503 without changing its broader opt-in retry policy, byte caps, or cancellation semantics.
- [x] 3. Add speci `HttpRequestOptions.metadata` and pass descriptor metadata through `createClient` without changing descriptor typing.
- [x] 4. Mark typed contract GET/HEAD operations at the `createAdtClient` composition boundary, preserving endpoint metadata overrides and leaving raw fetch unmarked by default.
- [x] 5. Implement the adapter's conservative single automatic transient retry for eligible GET/HEAD metadata-marked reads, including security/session/action/gCTS-mutation exclusions, cancellation-aware sleep, safe diagnostics, and same-semaphore-operation execution.
- [x] 6. Add the documented explicit raw-fetch opt-in for proven idempotent GET/HEAD requests while keeping default raw GETs single-attempt.
- [x] 7. Add parser, bounded-read, typed-client, raw-fetch, speci metadata, write/gCTS-mutation exclusion, cancellation, and semaphore-ordering regression tests.
- [x] 8. Update adt-client/speci public API comments or README files and truthful adt-mcp/website Layer-3 and comparison documentation, including non-goals.
- [x] 9. Run strict OpenSpec validation, focused speci/adt-client validation, adt-mcp tests when documentation is touched, formatting, and diff checks.
