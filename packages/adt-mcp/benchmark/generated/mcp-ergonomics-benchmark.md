---
title: MCP ergonomics benchmark
description: Deterministic offline comparison of the default fine-grained MCP tool surface, the implemented partial facade, and a projection of the complete intent-based facade.
---

# MCP ergonomics benchmark

> **Evidence boundaries — read before using these numbers.**
> - No live SAP system was contacted or validated. Surface measurement uses the real MCP registration path over in-memory transport; cited integration tests use in-process mocks/fixtures only.
> - Round trips are minimum MCP tools/call invocations in curated correct scripted sequences. They exclude MCP initialize, tools/list, HTTP sap_connect/sap_disconnect session lifecycle, retries, exploration, and remediation loops.
> - Tool-selection error rate is not measured. Static schema metrics cannot infer how often a real LLM chooses the wrong tool, and this benchmark deliberately does not invent such a metric.
> - sap_admin, sap_read, sap_search, sap_navigate, sap_quality, sap_activate, sap_write, and sap_transport are implemented production tools only when the server is explicitly configured with toolSurface=facade or toolSurface=both. The measured facade surface is partial and experimental; sap_admin implements exact MCP transport-control connect/disconnect session lifecycle aliases plus the read-only system_info/discovery slice and the four typed read-only FLP actions flp_list_catalogs, flp_list_groups, flp_list_tiles, and flp_get_tile plus the two typed read-only STRUST actions certificates_list_pses and certificates_list and the two typed write-gated STRUST mutation actions certificates_upload and certificates_delete plus the typed external-side-effects-gated RFC invocation action rfc plus the six typed read-only gCTS actions gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, and gcts_config_list plus the two typed write-gated gCTS config mutation actions gcts_config_set and gcts_config_unset plus the three typed transport-mutation-gated gCTS branch mutation actions gcts_create_branch, gcts_checkout_branch, and gcts_switch_branch plus the three typed transport-mutation-gated gCTS repository mutation actions gcts_create_repo, gcts_clone_repo, and gcts_pull plus the destructive-delete-gated gcts_delete_repo and gcts_delete_branch actions and the external-side-effects-gated gcts_commit and gcts_push actions, sap_quality implements syntax_check, local-only lint, local-only lint_and_fix, local-only list_rules, safe-execute unit_tests, and safe-execute atc_run, sap_activate implements only the mutating write-gated object/objects/package activation slice, sap_write implements only the mutating write-gated create_object_with_source composite slice plus the update_source/edit_method source-write slice, the destructive-delete-gated delete_object slice, the write-gated clone_object slice, and the write-gated checkin_dry_run/checkin_apply local-checkin slice, sap_transport implements the read-only inspect_current/list/inspect/objects/metadata transport-inspection slice plus write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete, and the surface does not include coarse gCTS dispatch, generic operation dispatch, or broader transport management.
> - The full multi-tool intent facade remains benchmark projection data only as a complete end-state surface. sap_admin is implemented as the partial connect/disconnect/system_info/discovery plus typed FLP-read, STRUST-read, and typed STRUST certificate-mutation slice plus the typed RFC invocation slice plus the six typed read-only gCTS actions plus the two typed write-gated gCTS config mutation actions plus the three typed transport-mutation-gated gCTS branch mutation actions plus the six typed repository mutation actions gcts_create_repo/gcts_clone_repo/gcts_delete_repo/gcts_pull/gcts_commit/gcts_push and the destructive-delete-gated branch mutation action gcts_delete_branch; connect and disconnect are MCP transport-control lifecycle aliases rather than CLI or repository operations, while coarse gcts remains projection-only and unlisted mutating gCTS operations fail closed, coarse certificates dispatch is deliberately absent from the typed projection, and generic operation dispatch remains projection-only. The implemented rfc action is an exact typed alias over fine-grained call_rfc behavior and does not imply generic ancillary-service dispatch. The exact canonical CLI adt rfc and gCTS commands already exist; this slice creates no CLI command. gcts_config_get, gcts_config_list, gcts_config_set, and gcts_config_unset are exact typed aliases over fine-grained gcts_config get/list/set/unset behavior; gcts_create_branch, gcts_checkout_branch, and gcts_switch_branch are exact typed aliases over the fine-grained branch mutation tools through shared operations; gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, and gcts_push are exact typed aliases over the fine-grained repository mutation tools through shared operations; gcts_delete_branch is an exact typed alias over the fine-grained branch-delete tool through the shared operation; and CLI-to-facade parity is transitive mock evidence through fine-grained equality rather than live validation; the CLI has no direct repo get command, so config list is the nearest CLI repository-metadata evidence. sap_quality, sap_activate, sap_write, and sap_transport appear in the projection as target end-state modeling even though partial slices are implemented; quality lint_and_fix and list_rules are implemented local lint helper actions, while clone_object is implemented in the partial facade without activation or rollback (create_object_with_source is implemented without activation or rollback, and destructive delete_object is implemented without confirmation, activation, or rollback semantics), activation/source writing remain mutating write-gated slices rather than default behavior, and write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete are implemented while other transport-management actions remain projection-only. Projection byte counts are exact only for the projection descriptors in this artifact.

This report is generated deterministically. Do not edit it by hand; regenerate it with:

```bash
bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache
```

Validate freshness with:

```bash
bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache
```

## Headline measurements

| Metric | Current fine-grained surface | Projected facade | Reduction | Reduction % |
| --- | ---: | ---: | ---: | ---: |
| Advertised tools | 120 | 8 | 112 | 93.33% |
| Compact tools/list result UTF-8 bytes | 115,485 | 20,005 | 95,480 | 82.68% |
| Input-schema UTF-8 bytes | 93,262 | 17,415 | 75,847 | 81.33% |
| Approximate tools/list tokens (heuristic) | 28,866 | 5,002 | 23,864 | 82.67% |
| Canonical scripted round trips (sum) | 25 | 20 | 5 | 20% |

The current surface advertises **120 tools**. Its compact serialized `tools/list` result is **115,485 UTF-8 bytes** / **115,461 Unicode characters**; per-tool input schemas sum to **93,262 UTF-8 bytes** / **93,248 Unicode characters**.

Current compact `tools/list` SHA-256 digest: `8524c9795c369ba70b6159804203c43979f2a8f03e27882b603be045c02d6f0e`. This fingerprint detects equal-length schema or description mutations that byte counts alone cannot distinguish.

The token row uses the explicit heuristic `ceil(unicode_characters / 4)` and is **approximate, not exact**. Exact bytes and characters are the reproducible measurements.

## Canonical scripted tasks

Canonical coverage: **14/14 tasks fully covered** by tools advertised in the current surface (100%).

| Task | Current sequence | Current round trips | Projected facade sequence | Projected round trips | Projection note |
| --- | --- | ---: | --- | ---: | --- |
| **Read source for a known object**<br>`read-object-source` | get_source | 1 | sap_read(source) | 1 | This is already a single-intent read; the projection does not reduce round trips. |
| **Search for an object and read its source**<br>`search-and-read-object` | search_objects<br>get_source | 2 | sap_search(objects)<br>sap_read(source) | 2 | Search and read remain separate intent surfaces, so the honest projection keeps two round trips. |
| **Inspect object structure**<br>`inspect-object-structure` | get_object_structure | 1 | sap_read(object_structure) | 1 | The current surface already exposes this as one read operation. |
| **Modify source with a lint and syntax gate**<br>`modify-source-safely` | get_source<br>update_source<br>check_syntax | 3 | sap_read(source)<br>sap_write(update_source)<br>sap_quality(syntax_check) | 3 | Safety still requires separate read, write, and verification decisions; internal SAP lock/HTTP calls are not MCP round trips in either shape. |
| **Verify and activate an object**<br>`verify-and-activate-object` | check_syntax<br>activate_object | 2 | sap_quality(syntax_check)<br>sap_activate(object) | 2 | Activation remains an explicit separate intent for write-safety reasons even in a facade. |
| **Run ATC for an object scope**<br>`run-atc-quality` | atc_run | 1 | sap_quality(atc_run) | 1 | ATC is already intent-shaped as a single operation; facade value is catalog consolidation rather than round-trip reduction. |
| **Run ABAP Unit tests**<br>`run-aunit-quality` | run_unit_tests | 1 | sap_quality(unit_tests) | 1 | AUnit execution is already one intent-level call; consolidation does not change this scripted count. |
| **Find and inspect a modifiable transport**<br>`inspect-current-transport` | cts_search_transports<br>cts_get_transport<br>cts_transport_objects | 3 | sap_transport(inspect_current) | 1 | The composite behavior is implemented in the opt-in partial facade. Projection retains it as part of the complete end-state transport intent; write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete are implemented, while other mutating transport actions remain projection-only. |
| **Create a transport request and task**<br>`create-transport-and-task` | cts_create_transport<br>cts_create_task | 2 | sap_transport(create_request_with_task) | 1 | The composite behavior is implemented in the opt-in partial facade through ADK's typed initial nested task path. Projection retains it as part of the complete end-state transport intent; release, reassign, update, and destructive delete are implemented in the partial production facade. |
| **Create an object with initial source and activate it**<br>`create-object-with-source` | create_object<br>update_source<br>activate_object | 3 | sap_write(create_object_with_source)<br>sap_activate(object) | 2 | The composite behavior is implemented in the opt-in partial facade as create_object_with_source: shell creation and the initial full-source write execute as one write intent through the exact shared creation and source-write behavior, without activation and without rollback of the shell on write failure. Activation intentionally remains a separate explicit sap_activate step, so projection retains it as part of the complete end-state object-creation intent; destructive delete_object and clone_object are implemented in the partial facade. |
| **Dry-run then apply a local checkin**<br>`checkin-local-directory` | checkin<br>checkin | 2 | sap_write(checkin_dry_run)<br>sap_write(checkin_apply) | 2 | The safe two-phase dry-run/apply boundary intentionally remains two MCP round trips. Both checkin facade actions are now implemented in the partial production facade; destructive delete_object and clone_object are implemented as well. |
| **Resolve a symbol definition**<br>`resolve-definition` | find_definition | 1 | sap_navigate(definition) | 1 | This is already one navigation call; the facade consolidates the name but does not reduce the count. |
| **Analyze object impact**<br>`analyze-object-impact` | find_references<br>get_callers_of | 2 | sap_navigate(impact) | 1 | End-state projection matches the implemented deterministic client-side references+callers composite. It is bounded direct evidence only, not a SAP-native endpoint or complete transitive impact analysis. |
| **Inspect package contents and object count**<br>`inspect-package-contents` | get_package | 1 | sap_read(package_overview) | 1 | The current surface already composes this overview through get_package(includeObjects=true), so the facade consolidates naming rather than reducing round trips. |

### Task detail and evidence

#### Read source for a known object

- **Goal:** Read the active main source of a known PROG, CLAS, or INTF object.
- **Baseline assumptions:** The object name and object type are already known. No exploratory search, retry, or oversized-source recovery is needed.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `get_source` — Fetch active source with objectType used for direct URI resolution.
    - implementation: `packages/adt-mcp/src/lib/tools/get-source.ts` — Tool input accepts objectName/objectType and delegates source retrieval.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Search for an object and read its source

- **Goal:** Find an object by query, select the exact match, then read its source.
- **Baseline assumptions:** The first search result set contains one exact match. The caller does not need additional disambiguation.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `search_objects` — Search repository objects and choose the exact object reference.
    - implementation: `packages/adt-mcp/src/lib/tools/search-objects.ts` — Tool performs quickSearch and returns object references.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `get_source` — Read the selected object source.
    - implementation: `packages/adt-mcp/src/lib/tools/get-source.ts` — Tool reads source after object resolution.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Inspect object structure

- **Goal:** Inspect includes, methods, attributes, and subcomponents of a known object.
- **Baseline assumptions:** The object name and object type are already known. The active version is sufficient.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `get_object_structure` — Fetch the object explorer tree for the object.
    - implementation: `packages/adt-mcp/src/lib/tools/get-object-structure.ts` — Tool dispatches to typed objectstructure endpoints or generic fallback.

#### Modify source with a lint and syntax gate

- **Goal:** Read current source, write a lint-gated replacement under the ADT lock protocol, then syntax-check the inactive draft.
- **Baseline assumptions:** The object exists and the caller has a transport when required. The write succeeds on the first attempt and no lock conflict occurs. update_source is used in its full-source mode with lintBeforeWrite enabled.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `get_source` — Read current source before constructing a correct replacement.
    - implementation: `packages/adt-mcp/src/lib/tools/get-source.ts` — Tool reads active or inactive source before editing.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `update_source` — Write replacement source; implementation acquires and releases the ADT lock internally.
    - implementation: `packages/adt-mcp/src/lib/tools/update-source.ts` — Tool implementation wraps the write in lock/PUT/unlock and supports lintBeforeWrite.
    - documentation: `packages/adt-mcp/AGENTS.md` — Package guide documents the lock protocol and unlock-on-failure invariant.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `check_syntax` — Run syntax check on the resulting draft before activation.
    - implementation: `packages/adt-mcp/src/lib/tools/check-syntax.ts` — Tool posts a typed checkObjectList and returns structured messages.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Verify and activate an object

- **Goal:** Run a syntax check and activate the object only when the scripted check gate passes.
- **Baseline assumptions:** The object exists and has no syntax errors. The caller already knows the object name and type.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `check_syntax` — Run the pre-activation syntax gate.
    - implementation: `packages/adt-mcp/src/lib/tools/check-syntax.ts` — Tool returns hasErrors/hasWarnings plus structured check reports.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `activate_object` — Activate the checked object.
    - implementation: `packages/adt-mcp/src/lib/tools/activate-object.ts` — Tool resolves object references and posts typed activation request.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Run ATC for an object scope

- **Goal:** Run ABAP Test Cockpit checks for one or more known objects and inspect findings.
- **Baseline assumptions:** The target objects are known. The ATC variant and scope are valid for the scripted system configuration.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `atc_run` — Execute ATC for the object scope and return normalized findings.
    - implementation: `packages/adt-mcp/src/lib/tools/atc-run.ts` — Tool accepts a canonical object/package/transport scope and enriches findings.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Run ABAP Unit tests

- **Goal:** Run AUnit tests for a known object or package and inspect the normalized test result.
- **Baseline assumptions:** The test target is known. No separate test-class discovery step is required.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `run_unit_tests` — Execute AUnit and return normalized results.
    - implementation: `packages/adt-mcp/src/lib/tools/run-unit-tests.ts` — Tool builds the AUnit run configuration and normalizes results.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Find and inspect a modifiable transport

- **Goal:** Find the current user’s modifiable workbench transport, inspect its header, and list its objects.
- **Baseline assumptions:** The first matching modifiable workbench transport is the intended request. No pagination or additional transport filtering is required.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `cts_search_transports` — Search transports filtered by owner, function, and modifiable status.
    - implementation: `packages/adt-mcp/src/lib/tools/cts-search-transports.ts` — Tool exposes user, trfunction, status, and maxResults filters.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `cts_get_transport` — Fetch header/details for the selected transport.
    - implementation: `packages/adt-mcp/src/lib/tools/cts-get-transport.ts` — Tool reads one transport request by number.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `cts_transport_objects` — List objects contained in the selected transport.
    - implementation: `packages/adt-mcp/src/lib/tools/cts-transport-objects.ts` — Tool lists and filters transport objects.

#### Create a transport request and task

- **Goal:** Create a workbench transport request and then create a modifiable task for the owner.
- **Baseline assumptions:** The owner is known and allowed to own the task. Transport creation succeeds and returns the parent request number.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `cts_create_transport` — Create the parent transport request.
    - implementation: `packages/adt-mcp/src/lib/tools/cts-create-transport.ts` — Tool posts the typed transport create request and extracts the transport number.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `cts_create_task` — Create and verify the owner task below the new request.
    - implementation: `packages/adt-mcp/src/lib/tools/cts-create-task.ts` — Tool delegates task creation and verification to the shared lifecycle service.

#### Create an object with initial source and activate it

- **Goal:** Create a new object, write initial source, and activate it.
- **Baseline assumptions:** The package and transport inputs are known when required. The object type is supported by create_object. No syntax-check remediation loop is required.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `create_object` — Create the empty object shell/metadata.
    - implementation: `packages/adt-mcp/src/lib/tools/create-object.ts` — Tool supports object creation through typed CRUD contracts.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `update_source` — Write the initial source under the lock protocol.
    - implementation: `packages/adt-mcp/src/lib/tools/update-source.ts` — Tool acquires a lock, writes source, and releases the lock.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `activate_object` — Activate the newly written object.
    - implementation: `packages/adt-mcp/src/lib/tools/activate-object.ts` — Tool posts typed activation object references.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Dry-run then apply a local checkin

- **Goal:** Build a dry-run checkin plan for a local serialized directory, inspect it, then apply the same checkin.
- **Baseline assumptions:** The local directory and format are already available to the MCP server process. The dry-run plan is acceptable and the scripted caller intentionally repeats the call with dryRun=false.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `checkin` — Run with dryRun=true to build the plan without modifying SAP.
    - implementation: `packages/adt-mcp/src/lib/tools/checkin-operations.ts` — Shared operation exposes dryRun and delegates to the shared CheckinService.
  - `checkin` — Run the accepted plan with dryRun=false.
    - implementation: `packages/adt-mcp/src/lib/tools/checkin-operations.ts` — The same shared operation applies the plan when dryRun is false.

#### Resolve a symbol definition

- **Goal:** Resolve an ABAP symbol or object name to its ADT object URI.
- **Baseline assumptions:** The symbol can be resolved through the current quick-search-backed implementation. Nested symbol navigation limitations in the current implementation are acceptable for this canonical task.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `find_definition` — Resolve the symbol/object to an ADT URI.
    - implementation: `packages/adt-mcp/src/lib/tools/find-definition.ts` — Tool documents the current quick-search fallback and nested-symbol limitation.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Analyze object impact

- **Goal:** Collect where-used references and upward callers for a known object before changing it.
- **Baseline assumptions:** The object can be resolved directly. A first-level where-used result and first-level caller hierarchy are sufficient for the scripted impact pass.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `find_references` — Collect where-used references through the two-step usageReferences protocol.
    - implementation: `packages/adt-mcp/src/lib/tools/find-references.ts` — Tool delegates to the shared typed usageReferences service.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `get_callers_of` — Collect upward call hierarchy entries.
    - implementation: `packages/adt-mcp/src/lib/tools/call-hierarchy.ts` — Tool exposes callers and callees hierarchy endpoints.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Inspect package contents and object count

- **Goal:** Read package metadata, list package objects, and collect the object count for a package overview.
- **Baseline assumptions:** The package exists and its objects fit within the includeObjects result limit. The package metadata, object list, and object count are all required for the overview.
- **Current coverage:** covered
- **Current sequence evidence:**
  - `get_package` — Read package metadata plus contained objects and their count with includeObjects=true.
    - implementation: `packages/adt-mcp/src/lib/tools/get-package.ts` — Tool supports includeObjects and returns objects plus count with package metadata.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

## Implemented partial facade

Status: `implemented_partial_experimental`. Measured through the real registration path in facade mode. This is not the full projected facade: sap_admin implements connect/disconnect/session lifecycle control plus read-only system_info/discovery, typed flp_list_catalogs/flp_list_groups/flp_list_tiles/flp_get_tile and certificates_list_pses/certificates_list reads, and write/destructive-delete-gated certificates_upload/certificates_delete mutations, and external-side-effects-gated rfc invocation plus typed read-only gcts_list_repos/gcts_get_repo/gcts_list_branches/gcts_log/gcts_config_get/gcts_config_list actions and typed write-gated gcts_config_set/gcts_config_unset mutations and typed transport-mutation-gated gcts_create_branch/gcts_checkout_branch/gcts_switch_branch mutations and typed transport-mutation-gated gcts_create_repo/gcts_clone_repo/gcts_pull repository mutations plus destructive-delete-gated gcts_delete_repo/gcts_delete_branch and external-side-effects-gated gcts_commit/gcts_push, while coarse gcts remains projection-only and unlisted mutating gCTS operations fail closed, coarse certificates dispatch is deliberately absent from the typed projection, and generic operation dispatch remains projection-only; transport implements the read-only inspect_current/list/inspect/objects/metadata inspection slice plus write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete, while other task-management actions remain projection-only; write implements only the create_object_with_source composite plus update_source/edit_method, write-gated destructive delete_object, write-gated clone_object, and checkin_dry_run/checkin_apply; quality implements syntax_check, local-only lint, local-only lint_and_fix, local-only list_rules, safe-execute unit_tests, and safe-execute atc_run. Activation implements only object/objects/package, mutates SAP repository state, and requires explicit write and activation policy enablement. Source writing mutates SAP repository state, uses SAP locks/transports, and requires explicit write policy enablement. Navigation is partial and read-only.

The explicit `facade` surface advertises **8 tools**: `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, `sap_transport`. Its compact serialized `tools/list` result is **35,560 UTF-8 bytes** / **35,556 Unicode characters**; per-tool input schemas sum to **30,872 UTF-8 bytes** / **30,868 Unicode characters**.

| Implemented facade tool | Input-schema UTF-8 bytes | Input-schema characters |
| --- | ---: | ---: |
| `sap_admin` | 13,311 | 13,311 |
| `sap_read` | 2,131 | 2,131 |
| `sap_search` | 1,573 | 1,573 |
| `sap_navigate` | 1,988 | 1,988 |
| `sap_quality` | 3,175 | 3,175 |
| `sap_activate` | 1,496 | 1,496 |
| `sap_write` | 3,555 | 3,551 |
| `sap_transport` | 3,643 | 3,643 |

This measurement is real production registration evidence for the implemented read/search/navigation/quality/activation/source-write/transport slice only. Transport inspection is partial and create_task/create_request_with_task/release/reassign/update are write-gated mutations; activation, source writing, and transport creation/release/reassignment are mutating and write-gated. It is not evidence for any unimplemented facade tool/action or live SAP behavior.

## Projected intent facade

Status: `projection_only_as_complete_facade`. The product plan names this final slot sap_admin/sap_manage; this projection chooses sap_admin. Renaming it to sap_manage would not materially change the comparison.

| Projected tool | Actions | Input-schema UTF-8 bytes |
| --- | --- | ---: |
| `sap_read` | source, object, object_structure, package_overview, system_info | 1,335 |
| `sap_search` | objects, object_source, packages | 1,106 |
| `sap_write` | create_object_with_source, update_source, edit_method, delete_object, clone_object, checkin_dry_run, checkin_apply | 1,964 |
| `sap_activate` | object, objects, package | 1,137 |
| `sap_quality` | syntax_check, atc_run, unit_tests, lint, lint_and_fix, list_rules | 1,336 |
| `sap_transport` | inspect_current, list, inspect, objects, metadata, create_task, create_request_with_task, update, delete, release, reassign | 1,564 |
| `sap_navigate` | definition, references, callers, callees, impact, type_hierarchy | 1,264 |
| `sap_admin` | connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, rfc, gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, gcts_delete_branch, gcts | 7,709 |

Projection cost is exact only for these benchmark descriptors. It is not the cost of the implemented partial facade measured above, and the complete multi-tool production facade remains unimplemented; production validation text, authorization metadata, schema splitting, and descriptions may be larger or smaller. sap_navigate, sap_quality, sap_activate, and sap_transport remain in this projection as end-state modeling even though partial slices are implemented.

## Largest current input schemas

| Current tool | Input-schema UTF-8 bytes | Input-schema characters |
| --- | ---: | ---: |
| `get_source` | 1,655 | 1,655 |
| `atc_run` | 1,550 | 1,550 |
| `flow_checkout_tr` | 1,525 | 1,525 |
| `import_transport` | 1,460 | 1,460 |
| `cts_transport_source_manifest` | 1,434 | 1,434 |
| `update_source` | 1,424 | 1,424 |
| `checkin` | 1,417 | 1,413 |
| `cts_transport_objects` | 1,247 | 1,247 |
| `clone_object` | 1,125 | 1,125 |
| `create_object` | 1,092 | 1,092 |

## Methodology

- createMcpServer() is connected to an MCP SDK Client using InMemoryTransport for both the default full surface and the explicit facade surface; clientFactory throws if any handler attempts to acquire an ADT client. The benchmark calls listTools() only.
- One round trip means one scripted MCP tools/call after initialization. Inputs are assumed correct, object resolution succeeds without retries, and no optional exploratory calls are included.
- Approximate token estimate uses ceil(unicode_characters / 4). It is a coarse heuristic, not a tokenizer result and not exact for any model.
- The product plan names this final slot sap_admin/sap_manage; this projection chooses sap_admin. Renaming it to sap_manage would not materially change the comparison. Projected sequences encode explicit composite-intent assumptions task by task.
- Exact byte/character measurements are for deterministic compact JSON.stringify serializations of SDK result objects. In-memory MCP transport does not expose raw wire bytes; no network wire capture is claimed.

## Rerun and freshness

```bash
# Regenerate both artifacts
bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache

# Fail if committed artifacts do not match the current tool surface
bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache
```

The artifacts intentionally contain no timestamp or random content. Any real tool registration, description, or schema change changes the deterministic bytes and fails freshness validation until the artifacts are regenerated.
