---
title: MCP ergonomics benchmark
description: Deterministic offline comparison of the explicit advanced full fine-grained MCP tool surface, the canonical implemented production facade (the default surface), the explicit hyperfocused opt-in surface, and an optimized projection of the end-state compact facade schema shape.
---

# MCP ergonomics benchmark

> **Evidence boundaries — read before using these numbers.**
> - No live SAP system was contacted or validated. Surface measurement uses the real MCP registration path over in-memory transport; cited integration tests use in-process mocks/fixtures only.
> - Round trips are minimum MCP tools/call invocations in curated correct scripted sequences. They exclude MCP initialize, tools/list, HTTP session connect/disconnect lifecycle, retries, exploration, and remediation loops.
> - Tool-selection error rate is not measured. Static schema metrics cannot infer how often a real LLM chooses the wrong tool, and this benchmark deliberately does not invent such a metric.
> - sap_admin, sap_read, sap_search, sap_navigate, sap_quality, sap_activate, sap_write, and sap_transport are implemented production tools and form the canonical default MCP tool surface. The facade provides complete coverage for the currently modeled projection actions: sap_admin implements every typed projection action except the deliberately unimplemented coarse gcts action; coarse certificates/flp dispatch and generic operation/parameters dispatch are deliberately unimplemented because they weaken validation and write-safety. The facade is canonical for the modeled intent surface; it is not a replacement for every fine-grained/advanced tool, and the fine-grained tools remain available through the explicit full or both surfaces without any capability removal. Composite write actions keep their documented boundaries: creation and clone composites never activate, checkin_apply preserves the shared activation behavior controlled by activate (default true), and composites add no rollback beyond the shared fine-grained behavior. sap_navigate impact is a deterministic client-side references+callers composite, not SAP-native transitive closure. Mutating actions remain write-gated exactly as the fine-grained operations they delegate to: activation requires general write plus activation enablement, transport mutations require transport-mutation enablement, destructive deletes require destructive-delete enablement, and RFC/gCTS external-side-effect actions require external-side-effects enablement; facade unit_tests and atc_run are safe-execute external-execution actions.
> - The optimized projection is a compact end-state schema-cost target only. It is not implemented production behavior, and no implemented facade action is projection-only: every projected canonical scripted step resolves against an implemented production facade action, with the single documented exception that the projected coarse gcts administration action is intentionally excluded and unimplemented. Coarse certificates/flp dispatch and generic operation/parameters dispatch are deliberately absent from both the typed projection and the implementation. The projection descriptors measure a hand-optimized compact schema shape; production validation text, authorization metadata, schema splitting, and descriptions may be larger or smaller.

This report is generated deterministically. Do not edit it by hand; regenerate it with:

```bash
bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache
```

Validate freshness with:

```bash
bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache
```

## Headline measurements

| Metric | Full fine-grained baseline | Production facade (default) | Reduction | Reduction % |
| --- | ---: | ---: | ---: | ---: |
| Advertised tools | 120 | 8 | 112 | 93.33% |
| Compact tools/list result UTF-8 bytes | 115,637 | 35,920 | 79,717 | 68.94% |
| Input-schema UTF-8 bytes | 93,369 | 30,956 | 62,413 | 66.85% |
| Approximate tools/list tokens (heuristic) | 28,904 | 8,979 | 19,925 | 68.94% |
| Canonical scripted round trips (sum) | 25 | 20 | 5 | 20% |

Baseline is the explicit advanced full fine-grained surface; productionFacade is the canonical implemented intent facade surface that is the default production surface. Canonical round trips compare the fine-grained baseline sequence (currentSequence) with the facade sequence (projectedSequence, now implemented by the production facade).

### Hyperfocused opt-in surface measurements

| Comparison | Advertised tools | tools/list UTF-8 bytes | Input-schema UTF-8 bytes | Approximate tools/list tokens |
| --- | ---: | ---: | ---: | ---: |
| Reduction from full baseline | 119 (99.17%) | 112,505 (97.29%) | 90,781 (97.23%) | 28,121 (97.29%) |
| Reduction from production facade | 7 (87.5%) | 32,788 (91.28%) | 28,368 (91.64%) | 8,196 (91.28%) |

Hyperfocused advertises **1 tool** with a compact serialized tools/list result of **3,132 UTF-8 bytes** and aggregate input schemas of **2,588 UTF-8 bytes**. Measured through the real registration path in explicit hyperfocused mode. This opt-in surface advertises exactly one sap tool with a compact discovery schema; runtime dispatch still validates through canonical facade schemas and implementations. The schema optimizes discovery token cost, not schema guidance. Destination/scoped execution is unsupported in this slice. This is not evidence for live SAP behavior.

The full fine-grained baseline advertises **120 tools**. Its compact serialized `tools/list` result is **115,637 UTF-8 bytes** / **115,613 Unicode characters**; per-tool input schemas sum to **93,369 UTF-8 bytes** / **93,355 Unicode characters**.

Baseline compact `tools/list` SHA-256 digest: `7e2ff92f5b180ae23ec1456fbeac3f2e6809ab8ed8e00c89403e30da861f65c2`. This fingerprint detects equal-length schema or description mutations that byte counts alone cannot distinguish.

The token row uses the explicit heuristic `ceil(unicode_characters / 4)` and is **approximate, not exact**. Exact bytes and characters are the reproducible measurements.

## Canonical scripted tasks

currentSequence is the fine-grained baseline sequence measured against the explicit full surface. projectedSequence is the facade sequence; the field name is retained for historical continuity, but every referenced action is implemented by the canonical production facade (see facadeActionCoverage).

Canonical coverage: **14/14 tasks fully covered** by tools advertised in the full fine-grained baseline surface (100%).

| Task | Fine-grained baseline sequence | Baseline round trips | Facade sequence | Facade round trips | Composition note |
| --- | --- | ---: | --- | ---: | --- |
| **Read source for a known object**<br>`read-object-source` | get_source | 1 | sap_read(source) | 1 | This is already a single-intent read; the projection does not reduce round trips. |
| **Search for an object and read its source**<br>`search-and-read-object` | search_objects<br>get_source | 2 | sap_search(objects)<br>sap_read(source) | 2 | Search and read remain separate intent surfaces, so the honest projection keeps two round trips. |
| **Inspect object structure**<br>`inspect-object-structure` | get_object_structure | 1 | sap_read(object_structure) | 1 | The current surface already exposes this as one read operation. |
| **Modify source with a lint and syntax gate**<br>`modify-source-safely` | get_source<br>update_source<br>check_syntax | 3 | sap_read(source)<br>sap_write(update_source)<br>sap_quality(syntax_check) | 3 | Safety still requires separate read, write, and verification decisions; internal SAP lock/HTTP calls are not MCP round trips in either shape. |
| **Verify and activate an object**<br>`verify-and-activate-object` | check_syntax<br>activate_object | 2 | sap_quality(syntax_check)<br>sap_activate(object) | 2 | Activation remains an explicit separate intent for write-safety reasons even in a facade. |
| **Run ATC for an object scope**<br>`run-atc-quality` | atc_run | 1 | sap_quality(atc_run) | 1 | ATC is already intent-shaped as a single operation; facade value is catalog consolidation rather than round-trip reduction. |
| **Run ABAP Unit tests**<br>`run-aunit-quality` | run_unit_tests | 1 | sap_quality(unit_tests) | 1 | AUnit execution is already one intent-level call; consolidation does not change this scripted count. |
| **Find and inspect a modifiable transport**<br>`inspect-current-transport` | cts_search_transports<br>cts_get_transport<br>cts_transport_objects | 3 | sap_transport(inspect_current) | 1 | The composite behavior is implemented in the canonical production facade. The optimized projection retains it as part of the complete end-state transport intent; write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete are implemented production actions, while broader task-management actions outside the modeled intent surface remain unimplemented and fail closed. |
| **Create a transport request and task**<br>`create-transport-and-task` | cts_create_transport<br>cts_create_task | 2 | sap_transport(create_request_with_task) | 1 | The composite behavior is implemented in the canonical production facade through ADK's typed initial nested task path. The optimized projection retains it as part of the complete end-state transport intent; release, reassign, update, and destructive delete are implemented production facade actions. |
| **Create an object with initial source and activate it**<br>`create-object-with-source` | create_object<br>update_source<br>activate_object | 3 | sap_write(create_object_with_source)<br>sap_activate(object) | 2 | The composite behavior is implemented in the canonical production facade as create_object_with_source: shell creation and the initial full-source write execute as one write intent through the exact shared creation and source-write behavior, without activation and without rollback of the shell on write failure. Activation intentionally remains a separate explicit sap_activate step, so the optimized projection retains it as part of the complete end-state object-creation intent; destructive delete_object and clone_object are implemented production facade actions. |
| **Dry-run then apply a local checkin**<br>`checkin-local-directory` | checkin<br>checkin | 2 | sap_write(checkin_dry_run)<br>sap_write(checkin_apply) | 2 | The safe two-phase dry-run/apply boundary intentionally remains two MCP round trips. Both checkin facade actions are implemented in the canonical production facade; destructive delete_object and clone_object are implemented as well. |
| **Resolve a symbol definition**<br>`resolve-definition` | find_definition | 1 | sap_navigate(definition) | 1 | This is already one navigation call; the facade consolidates the name but does not reduce the count. |
| **Analyze object impact**<br>`analyze-object-impact` | find_references<br>get_callers_of | 2 | sap_navigate(impact) | 1 | End-state projection matches the implemented deterministic client-side references+callers composite. It is bounded direct evidence only, not a SAP-native endpoint or complete transitive impact analysis. |
| **Inspect package contents and object count**<br>`inspect-package-contents` | get_package | 1 | sap_read(package_overview) | 1 | The current surface already composes this overview through get_package(includeObjects=true), so the facade consolidates naming rather than reducing round trips. |

### Task detail and evidence

#### Read source for a known object

- **Goal:** Read the active main source of a known PROG, CLAS, or INTF object.
- **Baseline assumptions:** The object name and object type are already known. No exploratory search, retry, or oversized-source recovery is needed.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `get_source` — Fetch active source with objectType used for direct URI resolution.
    - implementation: `packages/adt-mcp/src/lib/tools/get-source.ts` — Tool input accepts objectName/objectType and delegates source retrieval.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Search for an object and read its source

- **Goal:** Find an object by query, select the exact match, then read its source.
- **Baseline assumptions:** The first search result set contains one exact match. The caller does not need additional disambiguation.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `search_objects` — Search repository objects and choose the exact object reference.
    - implementation: `packages/adt-mcp/src/lib/tools/search-objects.ts` — Tool performs quickSearch and returns object references.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `get_source` — Read the selected object source.
    - implementation: `packages/adt-mcp/src/lib/tools/get-source.ts` — Tool reads source after object resolution.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Inspect object structure

- **Goal:** Inspect includes, methods, attributes, and subcomponents of a known object.
- **Baseline assumptions:** The object name and object type are already known. The active version is sufficient.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `get_object_structure` — Fetch the object explorer tree for the object.
    - implementation: `packages/adt-mcp/src/lib/tools/get-object-structure.ts` — Tool dispatches to typed objectstructure endpoints or generic fallback.

#### Modify source with a lint and syntax gate

- **Goal:** Read current source, write a lint-gated replacement under the ADT lock protocol, then syntax-check the inactive draft.
- **Baseline assumptions:** The object exists and the caller has a transport when required. The write succeeds on the first attempt and no lock conflict occurs. update_source is used in its full-source mode with lintBeforeWrite enabled.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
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
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `check_syntax` — Run the pre-activation syntax gate.
    - implementation: `packages/adt-mcp/src/lib/tools/check-syntax.ts` — Tool returns hasErrors/hasWarnings plus structured check reports.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `activate_object` — Activate the checked object.
    - implementation: `packages/adt-mcp/src/lib/tools/activate-object.ts` — Tool resolves object references and posts typed activation request.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Run ATC for an object scope

- **Goal:** Run ABAP Test Cockpit checks for one or more known objects and inspect findings.
- **Baseline assumptions:** The target objects are known. The ATC variant and scope are valid for the scripted system configuration.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `atc_run` — Execute ATC for the object scope and return normalized findings.
    - implementation: `packages/adt-mcp/src/lib/tools/atc-run.ts` — Tool accepts a canonical object/package/transport scope and enriches findings.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Run ABAP Unit tests

- **Goal:** Run AUnit tests for a known object or package and inspect the normalized test result.
- **Baseline assumptions:** The test target is known. No separate test-class discovery step is required.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `run_unit_tests` — Execute AUnit and return normalized results.
    - implementation: `packages/adt-mcp/src/lib/tools/run-unit-tests.ts` — Tool builds the AUnit run configuration and normalizes results.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Find and inspect a modifiable transport

- **Goal:** Find the current user’s modifiable workbench transport, inspect its header, and list its objects.
- **Baseline assumptions:** The first matching modifiable workbench transport is the intended request. No pagination or additional transport filtering is required.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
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
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `cts_create_transport` — Create the parent transport request.
    - implementation: `packages/adt-mcp/src/lib/tools/cts-create-transport.ts` — Tool posts the typed transport create request and extracts the transport number.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `cts_create_task` — Create and verify the owner task below the new request.
    - implementation: `packages/adt-mcp/src/lib/tools/cts-create-task.ts` — Tool delegates task creation and verification to the shared lifecycle service.

#### Create an object with initial source and activate it

- **Goal:** Create a new object, write initial source, and activate it.
- **Baseline assumptions:** The package and transport inputs are known when required. The object type is supported by create_object. No syntax-check remediation loop is required.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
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
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `checkin` — Run with dryRun=true to build the plan without modifying SAP.
    - implementation: `packages/adt-mcp/src/lib/tools/checkin-operations.ts` — Shared operation exposes dryRun and delegates to the shared CheckinService.
  - `checkin` — Run the accepted plan with dryRun=false.
    - implementation: `packages/adt-mcp/src/lib/tools/checkin-operations.ts` — The same shared operation applies the plan when dryRun is false.

#### Resolve a symbol definition

- **Goal:** Resolve an ABAP symbol or object name to its ADT object URI.
- **Baseline assumptions:** The symbol can be resolved through the current quick-search-backed implementation. Nested symbol navigation limitations in the current implementation are acceptable for this canonical task.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `find_definition` — Resolve the symbol/object to an ADT URI.
    - implementation: `packages/adt-mcp/src/lib/tools/find-definition.ts` — Tool documents the current quick-search fallback and nested-symbol limitation.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Analyze object impact

- **Goal:** Collect where-used references and upward callers for a known object before changing it.
- **Baseline assumptions:** The object can be resolved directly. A first-level where-used result and first-level caller hierarchy are sufficient for the scripted impact pass.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `find_references` — Collect where-used references through the two-step usageReferences protocol.
    - implementation: `packages/adt-mcp/src/lib/tools/find-references.ts` — Tool delegates to the shared typed usageReferences service.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.
  - `get_callers_of` — Collect upward call hierarchy entries.
    - implementation: `packages/adt-mcp/src/lib/tools/call-hierarchy.ts` — Tool exposes callers and callees hierarchy endpoints.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

#### Inspect package contents and object count

- **Goal:** Read package metadata, list package objects, and collect the object count for a package overview.
- **Baseline assumptions:** The package exists and its objects fit within the includeObjects result limit. The package metadata, object list, and object count are all required for the overview.
- **Baseline coverage:** covered
- **Baseline sequence evidence:**
  - `get_package` — Read package metadata plus contained objects and their count with includeObjects=true.
    - implementation: `packages/adt-mcp/src/lib/tools/get-package.ts` — Tool supports includeObjects and returns objects plus count with package metadata.
    - integration-test: `packages/adt-mcp/tests/integration.test.ts` — In-process mock/fixture integration coverage; not live SAP evidence.

## Production facade action coverage

Mechanical coverage proof: for every canonical projected step the referenced facade tool must exist in the implemented production facade tools/list surface and its action must be present in that tool actual tools/list action enum. projectionOnlyActions compares the optimized projection action enums against the implemented typed actions after excluding documented intentionally unimplemented actions; an empty list means the projection models no action that the production facade lacks beyond intentional exclusions. unmodeledImplementedActions is the reverse comparison: an empty list means the production facade implements no action absent from the optimized projection action model.

Canonical scripted steps covered by the implemented production facade: **20/20**.

| Facade tool | Implemented actions (actual tools/list enum) |
| --- | --- |
| `sap_admin` | connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, rfc, gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, gcts_delete_branch |
| `sap_read` | source, object, object_structure, package_overview, system_info |
| `sap_search` | objects, object_source, packages |
| `sap_navigate` | definition, references, callers, callees, impact, type_hierarchy |
| `sap_quality` | syntax_check, lint, unit_tests, atc_run, lint_and_fix, list_rules |
| `sap_activate` | object, objects, package |
| `sap_write` | create_object_with_source, update_source, edit_method, delete_object, clone_object, checkin_dry_run, checkin_apply |
| `sap_transport` | inspect_current, list, inspect, objects, metadata, create_task, create_request_with_task, release, reassign, update, delete |

The projected coarse gcts action is intentionally excluded and unimplemented: gCTS operations are exposed as exact typed actions instead, and unlisted mutating gCTS operations fail closed. Coarse certificates dispatch and coarse flp dispatch are deliberately unimplemented in both the projection and the implementation. Generic operation/parameters dispatch is deliberately unimplemented in both the projection and the implementation because it weakens validation and write-safety. These exclusions are design decisions, not missing coverage.

## Production facade schema budget

Initial ratchet budgets, not proof of optimal ergonomics. They deterministically prevent silent schema-cost regressions of the canonical production facade surface.

| Measurement | Value | Budget |
| --- | ---: | ---: |
| tools/list serialized UTF-8 bytes | 35,920 | 40,000 |
| tools/list approximate heuristic tokens | 8,979 | 10,000 |
| Aggregate input-schema UTF-8 bytes | 30,956 | 32,000 |
| Aggregate input-schema approximate heuristic tokens | 7,738 | 8,000 |
| Largest per-tool input-schema UTF-8 bytes | 13,312 | 15,000 |
| Largest per-tool input-schema approximate heuristic tokens | 3,328 | 3,750 |

All initial ratchet budgets are met.

## Implemented production facade (default surface)

Status: `implemented_production_default`. Measured through the real registration path in facade mode, which is the default production surface. The facade is canonical for the modeled intent surface and implements complete coverage for the currently modeled projection actions: sap_admin implements connect/disconnect session lifecycle control, read-only system_info/discovery, typed flp_list_catalogs/flp_list_groups/flp_list_tiles/flp_get_tile and certificates_list_pses/certificates_list reads, write/destructive-delete-gated certificates_upload/certificates_delete mutations, external-side-effects-gated rfc invocation, typed read-only gcts_list_repos/gcts_get_repo/gcts_list_branches/gcts_log/gcts_config_get/gcts_config_list actions, typed write-gated gcts_config_set/gcts_config_unset mutations, typed transport-mutation-gated gcts_create_branch/gcts_checkout_branch/gcts_switch_branch mutations, typed transport-mutation-gated gcts_create_repo/gcts_clone_repo/gcts_pull repository mutations, destructive-delete-gated gcts_delete_repo/gcts_delete_branch, and external-side-effects-gated gcts_commit/gcts_push. The coarse gcts action is deliberately unimplemented and unlisted mutating gCTS operations fail closed; coarse certificates/flp dispatch and generic operation/parameters dispatch are deliberately absent. sap_transport implements the read-only inspect_current/list/inspect/objects/metadata inspection slice plus write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete. sap_write implements create_object_with_source, update_source/edit_method, write-gated destructive delete_object, write-gated clone_object, and checkin_dry_run/checkin_apply; composite creation/clone actions never activate, checkin_apply preserves the shared activation behavior controlled by activate (default true), and composites add no rollback beyond the shared fine-grained behavior. sap_quality implements syntax_check, local-only lint, local-only lint_and_fix, local-only list_rules, safe-execute unit_tests, and safe-execute atc_run. sap_activate implements object/objects/package, mutates SAP repository state, and requires explicit write and activation policy enablement. sap_navigate impact is a deterministic client-side references+callers composite, not SAP-native transitive closure. This is not evidence for live SAP behavior.

The canonical `facade` surface — the default production surface — advertises **8 tools**: `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, `sap_transport`. Its compact serialized `tools/list` result is **35,920 UTF-8 bytes** / **35,916 Unicode characters**; per-tool input schemas sum to **30,956 UTF-8 bytes** / **30,952 Unicode characters**.

| Production facade tool | Input-schema UTF-8 bytes | Input-schema characters |
| --- | ---: | ---: |
| `sap_admin` | 13,312 | 13,312 |
| `sap_read` | 2,205 | 2,205 |
| `sap_search` | 1,584 | 1,584 |
| `sap_navigate` | 1,999 | 1,999 |
| `sap_quality` | 3,168 | 3,168 |
| `sap_activate` | 1,514 | 1,514 |
| `sap_write` | 3,543 | 3,539 |
| `sap_transport` | 3,631 | 3,631 |

This measurement is real production registration evidence for the implemented canonical facade surface. It is not evidence for live SAP behavior, and the facade does not replace the fine-grained/advanced tools, which remain available through the explicit `full` or `both` surfaces.

## Optimized projection target

Status: `optimized_projection_target`. The product plan names this final slot sap_admin/sap_manage; this projection chooses sap_admin. Renaming it to sap_manage would not materially change the comparison.

| Projected tool | Actions | Input-schema UTF-8 bytes |
| --- | --- | ---: |
| `sap_read` | source, object, object_structure, package_overview, system_info | 1,335 |
| `sap_search` | objects, object_source, packages | 1,106 |
| `sap_write` | create_object_with_source, update_source, edit_method, delete_object, clone_object, checkin_dry_run, checkin_apply | 1,878 |
| `sap_activate` | object, objects, package | 1,137 |
| `sap_quality` | syntax_check, atc_run, unit_tests, lint, lint_and_fix, list_rules | 1,336 |
| `sap_transport` | inspect_current, list, inspect, objects, metadata, create_task, create_request_with_task, update, delete, release, reassign | 1,564 |
| `sap_navigate` | definition, references, callers, callees, impact, type_hierarchy | 1,264 |
| `sap_admin` | connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, rfc, gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, gcts_delete_branch, gcts | 7,502 |

The optimized projection is a compact end-state schema-cost target only. It is not the implemented production facade measured above, and no implemented facade action is projection-only; production validation text, authorization metadata, schema splitting, and descriptions may be larger or smaller.

## Largest baseline input schemas

| Baseline tool | Input-schema UTF-8 bytes | Input-schema characters |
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

- createMcpServer() is connected to an MCP SDK Client using InMemoryTransport for the explicit full fine-grained baseline surface, the explicit facade production surface, and the explicit hyperfocused opt-in surface; clientFactory throws if any handler attempts to acquire an ADT client. The benchmark calls listTools() only. Passing explicit surface modes keeps measurement independent of the developer machine MCP_TOOL_SURFACE.
- One round trip means one scripted MCP tools/call after initialization. Inputs are assumed correct, object resolution succeeds without retries, and no optional exploratory calls are included.
- Approximate token estimate uses ceil(unicode_characters / 4). It is a coarse heuristic, not a tokenizer result and not exact for any model.
- The product plan names this final slot sap_admin/sap_manage; this projection chooses sap_admin. Renaming it to sap_manage would not materially change the comparison. Projected sequences encode explicit composite-intent assumptions task by task and are implemented by the production facade for every canonical scripted step.
- Initial ratchet budgets, not proof of optimal ergonomics. They deterministically prevent silent schema-cost regressions of the canonical production facade surface.
- Exact byte/character measurements are for deterministic compact JSON.stringify serializations of SDK result objects. In-memory MCP transport does not expose raw wire bytes; no network wire capture is claimed.

## Rerun and freshness

```bash
# Regenerate both artifacts
bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache

# Fail if committed artifacts do not match the current tool surface
bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache
```

The artifacts intentionally contain no timestamp or random content. Any real tool registration, description, or schema change changes the deterministic bytes and fails freshness validation until the artifacts are regenerated.
