# Design

Schema/contract/client layering is retained. The contract takes only a discovery-proven collection URI and an object name, appends one encoded lowercase object segment, and reads `/source/main` as evidenced JSON. The client resolves the exact Atom category, rejects missing/ambiguous/unsafe discovery hrefs, and performs no Eclipse-platform routing.

The ADK model validates the object-root `blue:blueSource` envelope fail-closed: returned name must match, returned type must be exactly `TRAN/T`, and package evidence must exist. `/source/main` must be AFF v1 and must contain header description and original language. Dialog and report transactions must contain their program/report name and dynpro number. Other transaction families throw `TRANSACTION_TYPE_UNSUPPORTED` so transport materialization records an unsupported object instead of emitting a hollow artifact.

The materialization policy adds `TRAN` only to the direct metadata-snapshot sets. Existing generic direct-row evidence requires matching original and repository `R3TR/TRAN` identity and name. The positive `TRAN/T` subtype validation occurs at load time from typed ADT evidence.

No abapGit payload fields beyond typed evidence are serialized. GUI attributes and translation rows are omitted rather than guessed. The resulting artifact remains explicitly caveated as `METADATA_SNAPSHOT_ACTIVE_HEAD` and `.adt` carries provenance/index/ownership metadata only.
