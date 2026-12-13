# @abapify/adt-tui

[![npm](https://img.shields.io/npm/v/%40abapify%2Fadt-tui)](https://www.npmjs.com/package/@abapify/adt-tui)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/abapify/adt-cli/blob/main/LICENSE)

Terminal UI components for ADT - page-based navigation with Ink.

## Install

```bash
npm install @abapify/adt-tui
```

## Usage

```ts
import { run } from '@abapify/adt-tui';

await run({
  fetch: async (uri) => {
    const data = await client.fetch(uri);
    return typeof data === 'string' ? data : JSON.stringify(data);
  },
  startUrl: '/sap/bc/adt/repository/nodestructure',
});
```

## Features

- Ink-based terminal UI for browsing ADT resources
- Discovery-first ADT command center for read-only navigation
- Operational-area grouping for repository, transport, quality, workbench, security, runtime, and system services
- Generic read-only object inspection for XML, JSON, and plain-text source responses
- Paginated ABAP source viewer with line numbers
- Adaptive bounded scrolling windows for long typed content (e.g. message-class message lists) with hidden-row indicators; page content with `n`/`p` while arrow keys stay on menu navigation
- Typed read-only object pages for CLAS, INTF, PROG, PROG/I, FUGR, MSAG, DDLS, DCLS, SRVD, BDEF, SRVB, DOMA, DTEL, TABL, TABL/DS, TTYP, XSLT, DEVC, and ENHO/XHH; source-centric pages expose source navigation, all are backed by canonical schemas and fixture-based tests, and no live SAP validation is claimed
- Evidence-activated read-only transaction rendering when the host wires `readVerifiedTransaction` to `TransactionsService.getWithSource()`; host results are runtime-validated, enrichment is bounded, dialog/report payloads accepted by the narrow AFF v1 contract render typed evidence, while other families or timed-out/unverifiable reads fall back generically
- Page-based navigation with link following

## Bounded content windows

When `stdout.rows` is available, long content windows size themselves from the terminal height. Inside `PageRenderer`, the budget reserves rows for the page frame, menu, footer, surface-specific metadata/spacing, and paging indicators; standalone embedders must account for their own surrounding rows explicitly. Terminal resize re-renders recompute this row budget through the stdout stream supplied to Ink. When rows are unavailable or invalid (for example non-TTY output or unit-test stdout), windows use deterministic fallbacks: 20 rows for generic `WindowedRows` content and 30 rows for the text/source preview.

This is a bounded row budget, not exact viewport geometry. Rows are React nodes and long rows or labels can wrap to multiple terminal lines; very small terminals can also be shorter than the fixed surrounding UI. Paging indicators are conditionally rendered but conservatively reserved. Current pages support at most one paged content window per page because Ink broadcasts keyboard input to every input hook.

## Documentation

**[adt-cli.netlify.app/sdk/packages/adt-tui](https://adt-cli.netlify.app/sdk/packages/adt-tui)**

---

Part of [**abapify**](https://github.com/abapify/adt-cli) — open, typed tooling for SAP ABAP Development Tools (ADT): CLI, MCP server, and SDK.
