# Direct transaction active-head metadata snapshots

## Why

Transport rows can contain direct `R3TR TRAN` identities. SAP Eclipse evidence shows that transactions are blue generic objects with the exact Atom discovery category `http://www.sap.com/wbobj/trant` / `trant`, workbench type `TRAN/T`, blue XML object-root properties, and JSON source content at `/source/main`. Generic blue metadata alone is insufficient for a non-deceptive abapGit transaction snapshot because it lacks the transaction program/dynpro/type evidence.

## What Changes

- Add read-only, discovery-mediated transaction object-root and `/source/main` contracts.
- Add a read-only `TRAN` ADK model that validates response identity/type/package and official AFF v1 transaction evidence.
- Materialize only direct `R3TR TRAN` rows as explicitly inexact active-head metadata snapshots.
- Support only dialog and report transactions whose AFF evidence contains program/report name and dynpro number. Parameter, OO, variant, malformed, or incomplete transactions fail closed.
- Serialize only evidenced name, original-language description, transaction type, program/report name, and dynpro number through the existing abapGit TRAN handler. GUI flags and additional texts are not fabricated.

## Evidence Constraints

- Eclipse platform `wbobj2` paths are not public REST routes and are not used.
- Discovery resolution requires exact Atom category scheme `http://www.sap.com/wbobj/trant` plus term `trant`.
- `/source/main` uses `application/json` according to SAP plugin bytecode and supplies the AFF v1 transaction payload. The object root uses blues v1/v2 XML.
