# Tasks — Add Transaction TUI Page

- [x] 1. Add red-before transaction seam/page tests covering dialog/report rendering, unsupported families, invalid evidence, namespace paths, control endpoints, missing consistency evidence, fallback, links, and window/stable-key boundaries.
- [x] 2. Add the narrow optional verified-transaction read port and navigation-entry enrichment without changing generic fetch behavior for other object types.
- [x] 3. Implement evidence-based canonical object URL matching and transaction metadata hint extraction.
- [x] 4. Implement the typed read-only dialog/report transaction page using service-returned metadata/AFF evidence, shared windowing, stable keys, and declared-link navigation only.
- [x] 5. Wire the CLI REPL to the real `services.transactions.getWithSource` port using one v2 client instance.
- [x] 6. Keep generated routes unchanged because activation is discovery-evidence based; update object coverage expectations only if needed to document that boundary.
- [x] 7. Evaluate and refresh compatibility/docs evidence only if the implemented surface is represented there.
- [x] 8. Run strict OpenSpec, adt-tui tests, affected typecheck/lint/build, downstream CLI checks, docs checks when applicable, formatting, diff, and local static-analysis validation.
