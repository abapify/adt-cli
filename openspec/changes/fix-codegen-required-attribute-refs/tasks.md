# Tasks — Honor `use="required"` on Attribute References in Generated TypeScript

- [x] 1. Add red-before ts-xsd unit coverage for ref-local `use="required"`, optional/default refs, and prohibited refs.
- [x] 2. Implement the generator fix in `packages/ts-xsd/src/codegen/ts-morph.ts` (`collectAttributes`).
- [x] 3. Rebuild ts-xsd and regenerate adt-schemas through the normal Nx codegen path; inspect generated drift.
- [x] 4. Run adt-schemas freshness/idempotency checks, tests, typecheck, lint, build.
- [x] 5. Run downstream adt-contracts typecheck/build/test if cardinality drift affects it.
- [x] 6. Run strict OpenSpec validation, format, and full verification gates.
