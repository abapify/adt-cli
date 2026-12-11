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
- Bounded scrolling windows for long typed content (e.g. message-class message lists) with hidden-row indicators; page content with `n`/`p` while arrow keys stay on menu navigation
- Typed read-only class inspection with include/source navigation
- Page-based navigation with link following

## Documentation

**[adt-cli.netlify.app/sdk/packages/adt-tui](https://adt-cli.netlify.app/sdk/packages/adt-tui)**

---

Part of [**abapify**](https://github.com/abapify/adt-cli) — open, typed tooling for SAP ABAP Development Tools (ADT): CLI, MCP server, and SDK.
