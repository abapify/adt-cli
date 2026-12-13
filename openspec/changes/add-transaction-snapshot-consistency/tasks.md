# Tasks

- [x] 1. Add red-before transaction consistency service tests for matching evidence, first exact source-relation ordering, mismatched/missing/malformed evidence, accepted href forms, unsafe/wrong-target hrefs, and concurrent evidence isolation.
- [x] 2. Add red-before adapter evidence-capture tests for concurrent scopes, absent evidence, automatic transient retry, and SAML retry final-response semantics.
- [x] 3. Implement the internal AsyncLocalStorage response-evidence capture seam and invoke it only for terminal successful non-SAML adapter responses.
- [x] 4. Implement transaction source-link/entity-tag validation and fail-closed consistency verification in `TransactionsService.getWithSource()` while preserving parallel reads and existing discovery/AFF errors.
- [x] 5. Export the narrow public error/result types required by the service without changing contract definitions or parsed-body behavior.
- [x] 6. Run strict OpenSpec validation, focused adt-client tests/typecheck/lint/build, downstream checks if exports require them, formatting, diff checks, and available local static-analysis delta.
