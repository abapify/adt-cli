# Tasks

- [x] 1. Add a per-SessionManager FIFO abortable initialization mutex and a cache-aware initialization entry point.
- [x] 2. Use the cache-aware serialized initialization path for adapter writes without changing boolean/admission semantics.
- [x] 3. Add deterministic fake-fetch regressions for one create across parallel first writes, waiting-caller behavior, queued cancellation, bounded failure cleanup, failure retry, and outer-semaphore non-deadlock.
- [x] 4. Run focused tests, package tests, test typecheck, typecheck, lint, build, strict OpenSpec validation, and formatting.
