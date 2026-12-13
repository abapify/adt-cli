# Proposal — Add Transaction TUI Page

## Why

R3TR TRAN transaction object URLs currently render only through the generic TUI fallback even though the client now has a narrow discovery-mediated `TransactionsService.getWithSource()` read path. That service validates AFF v1 and fails closed unless the Eclipse-evidenced metadata-link/source-response ETag consistency token matches. A truthful transaction page needs both blue metadata and AFF JSON, so copying an existing synchronous metadata-only page would either omit the transaction's essential business fields or invent consistency evidence the generic fetch abstraction cannot observe.

## What changes

- Add a narrow optional transaction-read seam to the TUI host API. The CLI REPL wires this seam to `client.services.transactions.getWithSource()`; other embedders may omit it and retain generic rendering.
- Add evidence-based read-only transaction rendering for dialog and report transactions only when the service-backed read succeeds, the verified service object URI matches the navigated object URL, the metadata identity is exactly `TRAN/T`, and the AFF payload is valid.
- Render parsed blue metadata, declared package/hypermedia/source links, validated AFF header/family fields, dialog or report target fields, and modeled user-interface attributes. Do not invent missing fields or write actions.
- Fall back to the existing generic raw-response page when no service seam exists, consistency/AFF/discovery validation fails, the URL is a control or subresource endpoint, the object identity cannot be matched safely, or the family is OO/parameter/variant.
- Keep the static `/sap/bc/adt/transactions` endpoint row as a generic recognition projection only; typed activation is discovery/service-evidence based and does not treat that row as canonical discovery truth.

## Scope boundaries

This slice does not implement writes, activation, locking, editing, creation, deletion, destination/auth behavior, live SAP validation, a broad asynchronous TUI rewrite, or typed support for other blue generic object types. Test evidence is synthetic/schema-shaped and mocked/service-level only. The equal-ETag result is narrow snapshot consistency evidence, not proof of transactional atomicity, and the page must not claim otherwise.
