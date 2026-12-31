# Outbound HTTP/WebSocket client failure diagnostics — surface research and boundary verdict

Status of the research behind the `adt diagnose` command-family boundary for outbound
HTTP/WebSocket client connection failures. Evidence levels are labeled explicitly:
**VERIFIED** (multiple independent public sources or in-repo captures) vs **HYPOTHESIS**
(unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/230 (bead `adt-rr0t`).

This is a diagnostics-command boundary, not a serialization boundary: the sibling
documents in [`../cts-boundaries/`](../cts-boundaries/) pin what object types may be
serialized; this document pins what the `adt diagnose` surface (and its MCP twin) may
promise for a failure class whose server-side evidence is not reachable through a
read-only ADT resource. The no-guessing discipline is the same one applied in
[r3tr-trob-dmc.md](../cts-boundaries/r3tr-trob-dmc.md), and the "adjacent surface
exists but serves a different owner family" pattern mirrors
[limu-docu.md](../cts-boundaries/limu-docu.md).

## Verdict

**No read-only ADT resource serves outbound HTTP/WebSocket client failure diagnostics,
so the CLI command and MCP tool requested by issue #230 must not be implemented from
available evidence — the boundary is pinned instead, and the issue's own alternative
disposition ("document the supported access path") is exercised.** The failure evidence
the issue asks for (request target, timestamp, response status, selected response
headers, correlation id) lives in ICM-managed surfaces: the `dev_icm` trace file, the
outbound client log configured by `icm/HTTP/logging_client_<xx>`, and the ST05
HTTP/APC trace records. The first two have no ADT collection at all; the third is
ADT-reachable only as (a) a read of the trace on/off state and (b) a deep-link that
hands the caller to SAP's TMC browser UI — SAP's own `st05/trace/directory` endpoint
returns no records. The read-only ADT diagnostics that do exist for this failure class
are already shipped: `adt diagnose dumps` (`/sap/bc/adt/runtime/dumps`) and
`adt diagnose traces` (`/sap/bc/adt/runtime/traces`), mirrored by the MCP tools
`get_short_dumps` and `get_traces`.

## What the failure class actually is

An ABAP program calls an external HTTP(S) endpoint through the ICF client stack
(`cl_http_client`, optionally against an SM59 RFC/HTTP destination) or opens a
WebSocket connection (APC client side).

- Client-side failure surface — **VERIFIED** (SAP Help "Example program: Executing
  an HTTP Request",
  https://help.sap.com/docs/ABAP_PLATFORM_2021/753088fc00704d0a80e7fbd6803c8adb/48c7c53bda5e31ebe10000000a42189b.html):
  `send( )` and `receive( )` raise the classic exception `http_communication_failure`
  when the network leg fails; the caller then queries `get_last_error` for an error
  code and message, and — when a response did arrive — reads
  `IF_HTTP_RESPONSE->GET_STATUS` (code/reason,
  https://help.sap.com/docs/ABAP_PLATFORM_NEW/753088fc00704d0a80e7fbd6803c8adb/48d5d9e2982b424be10000000a421937.html,
  https://abapedia.org/open-abap-core/if_http_response.intf.html). Destination-based
  clients (`create_by_destination`) and the STRUST trust-store prerequisite for
  HTTPS are public third-party documentation — **HYPOTHESIS** for exact release
  behavior: https://sapfixhub.com/classes/cl-http-client/.
- When the failure terminates the caller it can produce a short dump (surface 5 in
  the table below, already shipped).
- The wire-level evidence of _why_ the connection was rejected (request target,
  response status, response headers, correlation identifier) is retained
  **ICM-side**, not in the ABAP work process — the surfaces below enumerate where.

Issue #230's motivating example: an ABAP MQTT-over-WebSocket destination fails during
connection setup with a proxy-generated HTTP 4xx and a diagnostic response header, and
the caller needs to identify the rejecting layer without changing the destination or
enabling global tracing.

## What SAP offers, surface by surface — VERIFIED (public sources)

| #   | Surface                                                  | What it holds                                                                                                                                                                                      | Access path                                                                                                   | ADT-accessible?                                                                                                                                                      |
| --- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | ICM trace file (`dev_icm`)                               | Full request/response headers and, with `icm/trace_secured_data`, decrypted TLS payload                                                                                                            | SMICM (GUI) to set trace level/reset/display; file on the app-server host (`DIR_HOME`, reachable via AL11/OS) | **NO**                                                                                                                                                               |
| 2   | ICM outbound client log (`icm/HTTP/logging_client_<xx>`) | CLF-style entries for outbound client requests: target, timestamp, status, byte counts; header-field filters incl. `X-CorrelationId` (predefined `SAPSMD` filter)                                  | Log file on the app-server host; configured via profile/RZ11 parameters                                       | **NO**                                                                                                                                                               |
| 3   | ST05 HTTP trace + APC trace                              | Trace **records** of HTTP(S) and WebSocket communication: method, path, host, port, protocol, connection id, `STATUS_CODE`, `STATUS_PHRASE`, timings, calling program/line, `CLIENT`/`SERVER` role | ST05 GUI (activate/deactivate/display) and the TMC record viewer                                              | **Partially** — state is ADT-readable (GET); arming is a PUT (a configuration change); records are **not** ADT-readable (directory endpoint returns a TMC deep-link) |
| 4   | ABAP Cross Trace (`/sap/bc/adt/crosstrace/*`)            | Semantic end-to-end trace of **inbound** RAP/OData request processing (Gateway framework, SADL, BO behavior runtime)                                                                               | ADT "ABAP Cross Trace" view                                                                                   | Yes — but wrong scope (see below)                                                                                                                                    |
| 5   | Short dumps                                              | ICF-client failures that terminate the caller (e.g. `HTTP_COMMUNICATION_FAILURE` family)                                                                                                           | `adt diagnose dumps` / MCP `get_short_dumps`                                                                  | **YES — already shipped**                                                                                                                                            |
| 6   | SM59 destination maintenance + connection test           | Destination config; interactive connection test with trace output                                                                                                                                  | SM59 (GUI)                                                                                                    | **NO**                                                                                                                                                               |

Details and sources per surface:

1. **ICM trace file.** The canonical evidence-collection workflow is documented in
   SAP KBA 2547679: set `icm/trace_secured_data = TRUE` in RZ11 (dynamic, needed
   whenever the payload is TLS-encrypted), set trace level 3 in **SMICM** (GUI:
   Goto > Trace > Level), reproduce, reset level, then display/save the trace file
   (Goto > Trace File > Display All) — the file is `dev_icm` in `DIR_HOME`.
   **Record-and-restore discipline** (try/finally-shaped): capture the parameter's
   previous value in RZ11 before enabling it, and restore that previous value in
   the cleanup step — including when the reproduction attempt fails, so a failed
   diagnosis run never leaves TLS payload tracing enabled.
   https://userapps.support.sap.com/sap/support/knowledge/en/2547679.
   Without `icm/trace_secured_data`, the trace shows `BINDUMP of content denied`
   instead of payload (SAP Help parameter page for `icm/trace_secured_data`,
   https://help.sap.com/docs/ABAP_PLATFORM_2020/bd78479f4da741a59f5e2a418bd37908/82970f76ee2548a090101a921b205d78.html;
   SAP KBA 3373066, https://userapps.support.sap.com/sap/support/knowledge/en/3373066).
   Note: issue #230 refers to the ICM/client trace generically and names no profile
   parameter; the parameter names above come from SAP Help, not from the issue text.
2. **ICM outbound client log.** SAP Help "Setting Up Logging for Outbound Requests":
   `icm/HTTP/logging_client_<xx> = PREFIX=<...>, LOGFILE=<...> [, LOGFORMAT=...]
[, FILTER=...] [, MAXSIZEKB=...] ...` — an access-log for ICM **as HTTP client**,
   written to a log file on the app-server host (not supported in the Web
   Dispatcher). The `FILTER` attribute matches request/response headers, e.g. the
   predefined `SAPSMD` filter `{X-CorrelationId}i` — this is where the "correlation
   identifier" the issue asks about lives. SAP redacts sensitive fields by default
   (`Authorization`, `sap-password`, `SAP-R3Auth`, `proxy-authorization`,
   `MYSAPSSO2`, `sap-contextid`, `jsessionid`).
   https://help.sap.com/docs/ABAP_PLATFORM_2020/bd78479f4da741a59f5e2a418bd37908/0e676b2b582848ca9d12d17f628fdeca.html
3. **ST05 HTTP/APC trace.** ST05 covers seven trace types — SQL, Buffer, Enqueue,
   RFC, **HTTP** ("HTTP(S) communication"), **APC** ("WebSocket communication"), AMC
   (publish/subscribe) — SAP Community blog "ST05: Basic Use" (by SAP), Table 1:
   https://community.sap.com/t5/technology-blog-posts-by-sap/st05-basic-use/ba-p/13554382.
   The HTTP statement display carries method, status code, status text, scheme, host,
   port, `CLIENT`/`SERVER` role and path; the APC statement display carries executed
   action, protocol, host, port, role, path ("ST05: Aggregate Trace Records",
   https://community.sap.com/t5/technology-blog-posts-by-sap/st05-aggregate-trace-records/ba-p/13569482);
   the `ST05_HTTP_RECORD` DDIC structure fields (protocol, host, port, method, path,
   connection id, `STATUS_CODE`, `STATUS_PHRASE`, call/execution/idle times, data
   sent/received, program name/line, client/server type) are public:
   https://www.sapdatasheet.org/abap/tabl/st05_http_record.html. The trace types are
   also exposed programmatically through function group `ST05_API`
   (`ST05_ACTIVATE_TRACE` with `TRACE_TYPES` incl. `HTTP`/`APC`/`AUTH`,
   https://community.sap.com/t5/technology-blog-posts-by-sap/st05-application-programming-interface/ba-p/13634607).
   **Activation semantics matter:** tracing is armed per user and per application
   server instance, only one recording can be active per instance, and arming it is a
   configuration change — exactly what issue #230 forbids ("Do not enable tracing or
   change SAP configuration as part of a read operation").
   **ADT exposure — the closest surface, and it stops one step short.** The repo's
   cached discovery capture
   (`packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`, 539 collections)
   exposes exactly two ST05 collections, `Performance Trace State`
   (`/sap/bc/adt/st05/trace/state`) and `Performance Trace Directory`
   (`/sap/bc/adt/st05/trace/directory`), with no captured request/response contracts.
   Independent third-party ADT client implementations document the behavior:
   `@mcp-abap-adt/adt-clients` (`St05Trace.getState()/getDirectory()`,
   https://cdn.jsdelivr.net/npm/@mcp-abap-adt/adt-clients@22.0.1/docs/usage/CLIENT_API_REFERENCE.md)
   and arc-mcp/arc-1 (`src/adt/diagnostics.ts`,
   https://github.com/arc-mcp/arc-1/blob/main/src/adt/diagnostics.ts): the state
   document (`application/vnd.sap.adt.perf.trace.state.v1+xml`, namespace
   `http://www.sap.com/adt/tools/performance/tracestate`) carries per-instance
   on/off flags `sqlOn/bufOn/enqOn/rfcOn/httpOn/apcOn/amcOn/authOn` plus a filter
   (`traceUser`, `transactionCode`, `program`, `rfcFunction`, `url`, `wpId`) — so the
   **HTTP and APC (WebSocket) trace types are first-class in the ADT state API** —
   and the directory endpoint returns **a TMC deep-link URL to the record viewer,
   not records**: "SAP returns the ... deep-link as the place to read the recorded
   traces — there is no ADT record API" (arc-1 PR #510 live-verified on SAP releases
   7.58/8.16, with a clean 404 on NW 7.50 where the ST05 ADT API does not exist:
   https://github.com/arc-mcp/arc-1/pull/510). Arming the trace through ADT would be
   a `PUT .../trace/state` — a write, i.e. a configuration change, excluded by the
   issue's own read-only constraint.
4. **ABAP Cross Trace.** Designed for ABAP developers building OData services or
   RAP applications: "provides insights into the RAP runtime framework. This includes
   the processing of OData requests" (ADT release notes 3.14,
   https://help.sap.com/doc/b5d962b873bf412c82b7ea4b65f8a383/Dev/en-US/adt_abap_development_release_notes_EN.pdf;
   SAP Help "Using the ABAP Cross Trace",
   https://help.sap.com/docs/ABAP_PLATFORM_NEW/8132142fd1a144a59303663a03a7c2d4/d6fe4f8aa868462abb98f3c2c1101d9a.html;
   SAP Community troubleshooting overview,
   https://pages.community.sap.com/topics/abap-testing-analysis/troubleshooting).
   The repo's discovery capture shows the full collection family
   (`traces`, `records`, `record-content`, `activations`, `components`,
   `request_types`, `urimapping`) and the repo already carries the XSD-generated
   schema (`packages/adt-schemas/src/schemas/generated/schemas/sap/traces.ts`,
   namespace `http://www.sap.com/adt/crosstrace/traces`). **HYPOTHESIS:** no public
   source documents an outbound-HTTP-client component for Cross Trace, and its
   documented scope is inbound RAP/OData processing; the `components`/`request_types`
   inventories are not captured in-repo (no live system is available to this work),
   so the absence of an outbound-client component is asserted from the documented
   scope, not from a component list.
5. **Short dumps.** In-repo, VERIFIED: `adt diagnose dumps` GETs
   `/sap/bc/adt/runtime/dumps` (`packages/adt-cli/src/lib/commands/diagnose/dumps.ts`)
   and MCP tool `get_short_dumps` mirrors it
   (`packages/adt-mcp/src/lib/tools/get-short-dumps.ts`). Outbound client failures
   that terminate the caller surface here, but a proxy-rejected handshake usually
   returns control to the caller as an exception — no dump, no wire evidence.
6. **SM59.** Destination maintenance and the interactive connection test are GUI
   transactions. **HYPOTHESIS:** whether a connection-test trace is retrievable
   programmatically is unverified; nothing in the discovery capture suggests an ADT
   surface for it.

## Three-surface test (adapted to the diagnostics case) — VERIFIED

1. **ADT resource for the failure class: ABSENT.** The 539-collection discovery
   capture contains **zero** hrefs matching `icm` (case-insensitive) — no ICM trace,
   no outbound client log, no handshake log collection. The adjacent collections that
   do exist serve different owners: `crosstrace/*` (inbound RAP/OData cross trace),
   `runtime/traces/abaptraces` (ABAP trace files), `runtime/dumps` (short dumps,
   shipped), `applicationlog/objects` (the **APLOTYP workbench object type** — log
   object _definitions_ as editable WB objects, category scheme
   `http://www.sap.com/wbobj/applicationlogobjects`, with `properties`/`source`
   templates — not log content), `dlp/logpoints` (dynamic logpoints),
   `st05/trace/{state,directory}` (ST05 flags + deep-link).
2. **Read-only semantics: the adjacent ADT GETs deliver flags and a URL, not
   evidence.** `GET st05/trace/state` tells you whether HTTP/APC tracing is currently
   armed — useful situational awareness, but it contains none of the requested data
   fields. `GET st05/trace/directory` returns the TMC deep-link where records _would_
   be viewed. Arming a trace is `PUT` state (forbidden) and only then produces
   records readable in ST05/TMC — never through ADT.
3. **Time window + destination/target filter: not offered ADT-side.** The issue
   scopes itself with "where the SAP API permits it": the ST05 GUI display filter has
   trace types, trace period (activation→deactivation), client, user; the ICM client
   log filters on header fields (`X-CorrelationId`); but **no ADT-reachable API
   accepts a time window or a destination/target filter for this evidence** — the
   ADT ST05 state/directory collections expose no template links at all in the
   captured discovery.

## Why IMPLEMENT would ship a fake

- A `diagnose http-log`-style command with a bounded time window and a
  destination/URL filter cannot be backed by any ADT resource. It would have to
  fabricate the response contract, or silently call a non-ADT surface (app-server
  file access), or require arming a trace first — each option violates either the
  repo's no-guessing discipline or the issue's read-only constraint.
- The honest ADT-native read-only surface (`st05/trace/state` + the directory
  deep-link) answers a different question — "is HTTP/APC tracing currently armed on
  which instances, and where would recorded traces be viewed?" — and none of the
  issue's data fields (status, headers, correlation id). Shipping it labeled as
  "outbound HTTP/WebSocket failure diagnostics" would mislead incident responders
  into believing the evidence is retrievable through this CLI. It is a candidate for
  a separate, honestly-named feature; it is not the feature issue #230 requests.
- Mirroring a non-existent CLI command into an MCP tool would compound the
  fabrication (CLI ↔ MCP parity rule in `packages/adt-cli/AGENTS.md`).

## NEEDS-ACCESS contract (the boundary this pins)

Retrieving the outbound HTTP/WS failure evidence requires exactly one of:

- **ICM trace file access on the app server host** — `DIR_HOME`/`dev_icm*` via AL11
  or OS-level file access, plus a GUI session (or equivalent) for SMICM to set the
  trace level and for RZ11 to set `icm/trace_secured_data = TRUE` when the payload is
  TLS-encrypted. Time-window narrowing happens by resetting the trace before
  reproduction; target narrowing happens by reading the trace.
- **ICM outbound client log access on the app server host** — the
  `icm/HTTP/logging_client_<xx>` log file; requires the parameter to have been
  configured by an administrator (a configuration change, out of scope for a read
  operation) and OS/AL11 file access to read it.
- **An ST05 HTTP/APC trace recorded in advance** by someone authorized to arm
  tracing (ST05 GUI or `PUT /sap/bc/adt/st05/trace/state`), then read in the ST05 GUI
  or the TMC record viewer — the ADT `st05/trace/directory` deep-link points there.
  Records carry method, path, host, port, status code/phrase, timings, and the
  calling program — but not response headers and not the `X-CorrelationId` exchange.
- **A future SAP ADT resource** serving ICM/client-log entries read-only (none exists
  in the captured discovery).

Client-side alternatives that need no server access: the calling ABAP program's own
ICF-client error surface (`get_last_error` code/message, and
`IF_HTTP_RESPONSE->GET_STATUS` code/reason when a response arrived — see the
failure-class section above) and, when the failure terminates the caller, the
resulting short dump through the already-shipped `adt diagnose dumps`.

## Authorization requirements — VERIFIED (public sources) + explicit unknowns

Issue #230's acceptance criteria require documenting authorization requirements.
What public sources verify, and what remains unknown:

- **ST05 trace recording/analysis** — **VERIFIED**: transaction ST05 is protected by
  authorization object `S_ADMI_FCD`; `ST0M` authorizes activating/deactivating trace
  recording, `ST0R` authorizes analyzing traces, and there are no further checks —
  in particular any `ST0R` holder sees all trace records regardless of who activated
  the recording (SAP Community "ST05: Technical Background of Trace Recording and
  Analysis",
  https://community.sap.com/t5/technology-blog-posts-by-sap/st05-technical-background-of-trace-recording-and-analysis/ba-p/13551465;
  classic SAP Library "Performance Trace Overview",
  https://help.sap.com/saphelp_snc70/helpdata/en/5a/ace273ca0211d194b500a0c94260a5/content.htm).
- **SMICM / ICM administration** — SMICM is listed among the security-critical
  transactions gated by `S_ADMI_FCD` in SAP's Security Optimization Guide
  (**VERIFIED**,
  https://help.sap.com/doc/d8da69fe121747ae9c641beba04681ba/7.2.21/en-US/SecOptGuide.pdf);
  public object-definition listings map the `PADM` value (process administration,
  incl. displaying/deleting trace files) to SMICM — third-party mirrors only,
  **HYPOTHESIS** for the exact value.
- **RZ11 / `icm/HTTP/logging_client_<xx>` configuration** — profile-parameter
  administration, administrator-level; the exact authorization object for changing
  these parameters is **unknown** (not identified in the sources checked).
- **ICM trace/client-log file access** (`DIR_HOME` via AL11 or OS) — governed by OS
  file permissions on the app-server host; no SAP authorization object identified in
  the sources checked — **unknown / NEEDS-ACCESS**.
- **ADT `GET /sap/bc/adt/st05/trace/state`** — whether SAP re-checks `ST0M`/`ST0R`
  behind the ADT endpoint is not documented publicly; **HYPOTHESIS** that it does,
  **unknown** until verified against a live system.

## Dispositions considered and rejected

- **IMPLEMENT `adt diagnose http-log` with synthetic fixtures:** rejected — the
  real-system behavior is unprovable from repo evidence; the command would query an
  endpoint that does not exist. Same discipline as
  [r3tr-trob-dmc.md](../cts-boundaries/r3tr-trob-dmc.md) ("guessing the endpoint
  contract ... would ship a serializer that corrupts user objects" — here it would
  ship diagnostics that report nothing and claim success).
- **IMPLEMENT an ST05 state/deep-link reader under the issue's banner:** rejected
  for this issue — right surface, wrong question, zero requested fields (kept as
  possible follow-up material, explicitly not part of this boundary).
- **Doc-only without tests:** rejected — the merged boundary documents in
  [`../cts-boundaries/`](../cts-boundaries/) each pin their verdict with
  discriminating tests; this one follows the same pattern.

## Future-work contract (what IMPLEMENT must satisfy if the boundary lifts)

Any future implementation that re-opens this boundary inherits issue #230's
acceptance criteria unchanged:

- A read-only CLI command and corresponding MCP tool querying the supported
  SAP-side client/ICM diagnostics, with CLI + MCP parity
  (`packages/adt-cli/AGENTS.md`, service-layer rule).
- Queries bounded by time and narrowable by destination/target where the SAP API
  permits it.
- Output distinguishing missing log/endpoint, empty result, and insufficient
  authorization — never silently conflated.
- Sensitive request/response headers redacted by default.
- Documentation of SAP release and authorization requirements, including the cases
  that require host-level access outside ADT (this document's NEEDS-ACCESS and
  authorization sections).
- No enabling of tracing or other SAP configuration changes as part of a read
  operation.

## What evidence would change the verdict

- A refreshed discovery capture containing any ICM/client-log collection (an href
  under `/sap/bc/adt` serving ICM trace or outbound client log entries) — the CLI
  boundary test fails on icm/clientlog/HTTP-log/WebSocket/handshake href patterns
  and forces re-evaluation of this document.
- SAP shipping an ADT record API for ST05 traces (replacing the TMC deep-link with
  readable records), or documenting one publicly.
- An in-repo live capture of `st05/trace/state` (and, if it ever appears, a
  record-reading route) on a current release confirming `httpOn`/`apcOn` semantics —
  today the state/directory behavior is verified only through independent third-party
  client implementations plus arc-1's live verification, not through an in-repo
  fixture.
- Public documentation of an outbound-HTTP-client component in ABAP Cross Trace.

## Test markers

- `packages/adt-cli/tests/commands/diagnose-boundary.test.ts` — pins that the
  diagnose command family exposes exactly `dumps` + `traces` (no ICM/HTTP-log/
  WebSocket subcommand may be registered without re-evaluating this boundary), and
  pins the discovery-fixture evidence: zero hrefs matching the
  icm/clientlog/HTTP-log/WebSocket/handshake patterns (the review-cited
  `/sap/bc/adt/clientlog` appears in no public SAP ADT URI-prefix documentation or
  in this fixture — the pattern is a defensive catch), plus the exact
  st05/crosstrace/runtime-trace hrefs this document cites.
- `packages/adt-mcp/tests/diagnose-icm-boundary.test.ts` — pins the MCP scope
  catalogue on BOTH levels: top-level keys AND nested facade `actionClasses` ids
  (dynamic scopes such as `sap_admin` expose actions there, so a nested
  outbound-diagnostics action fails the pin too). Every name carrying a
  runtime-diagnostics noun — dump/trace, log/logs, http,
  websocket/websockets, icm, handshake/handshakes, the `diagnos\w*` family
  (diagnostics, diagnose), clientlog/clientlogs, outbound — at a word boundary
  must be exactly the two implemented keys, `get_short_dumps` + `get_traces` —
  exclusions are surgical (the exact `gcts_log` name — the gCTS repository log,
  as a top-level key and as the same-named action id wherever facades nest it,
  e.g. `gcts_config` and `sap_admin` — never a prefix), so a bogus
  `get_diagnostics`, `get_client_logs`, `get_clientlog`, `get_websockets`,
  `gcts_outbound_http_trace`, or `sap_admin.outbound_http_trace` still fails. Any
  new family name forces re-evaluation of this boundary.
