---
title: '@abapify/adt-tui'
description: Ink/React terminal UI framework for ADT navigation.
---

# `@abapify/adt-tui`

Page-based terminal UI for browsing ADT APIs. Built on [Ink](https://github.com/vadimdemedes/ink)
(React for the terminal). Pages return `PageResult` values; the framework
handles navigation and rendering.

## Install

```bash
bun add @abapify/adt-tui
```

## Public API

```ts
export { run, type RunOptions } from '@abapify/adt-tui';
export { App, type AppProps } from '@abapify/adt-tui';
export { Navigator } from '@abapify/adt-tui';
export { PageRenderer } from '@abapify/adt-tui';
export {
  WindowedRows,
  useAdaptiveContentPageSize,
  useContentWindow,
  contentWindow,
  clampWindowOffset,
  pageWindowOffset,
  DEFAULT_CONTENT_PAGE_SIZE,
  type AdaptiveContentPageSizeOptions,
  type ContentWindow,
  type ContentWindowInput,
  type PageWindowOffsetInput,
  type UseContentWindowInput,
  type WindowOffsetInput,
} from '@abapify/adt-tui';
export { NavigationProvider, useNavigation } from '@abapify/adt-tui';
export {
  parseResponse,
  getActionName,
  categorizeLinks,
} from '@abapify/adt-tui';
export { genericPage } from '@abapify/adt-tui';

export type {
  HypermediaLink,
  ParsedResponse,
  NavigationEntry,
  FetchFn,
  PageProps,
  PageResult,
  MenuItem,
  PageComponent,
  Route,
} from '@abapify/adt-tui';
```

## Dependencies

- `ink`, `react`
- Consumed by: [`adt-cli`](./adt-cli).

## Usage

Boot the TUI from a CLI command, passing in an initial fetch function
(typically backed by the ADT client) and a start URI:

```ts
import { run } from '@abapify/adt-tui';

await run({
  fetch: (uri) => client.request(uri),
  startUrl: '/sap/bc/adt/repository/nodestructure',
});
```

Or compose the primitives directly inside your own Ink app:

```tsx
import { App, Navigator, NavigationProvider } from '@abapify/adt-tui';
import { render } from 'ink';

render(
  <NavigationProvider>
    <App
      fetch={fetchFn}
      startUrl="/sap/bc/adt/discovery"
    />
  </NavigationProvider>,
);
```

Custom pages implement the `PageComponent` contract and return a
`PageResult` describing which link to follow next; the framework takes
care of history, rendering, and back-navigation.

## Typed read-only object pages

The packaged filesystem routes include typed read-only object pages for CLAS,
INTF, PROG, PROG/I, FUGR, MSAG, DDLS, DCLS, SRVD, BDEF, SRVB, DOMA,
DTEL, TABL, TABL/DS, TTYP, XSLT, DEVC, and ENHO/XHH.
Source-centric pages expose source navigation in addition to metadata. These
pages parse canonical contract schemas and are covered by checked-in
fixture-based tests. They do not implement writes, activation, locking, or
object-specific editing, and they do not claim live SAP validation. Other
registered object families continue to use the generic read-only XML/JSON/text
fallback.

Transactions are intentionally not a static filesystem route because their
collection path is discovery-mediated. When the host wires the optional
`readVerifiedTransaction` port to `TransactionsService.getWithSource()`, the
TUI can render a typed read-only transaction page from service-verified
metadata/AFF evidence. The port result is an untrusted host boundary value
that the TUI runtime-validates, and the enrichment read is bounded so a
pending service read cannot block ordinary navigation. Typed rendering is currently limited to dialog and report payloads accepted
by the narrow AFF v1 contract; OO, parameter, variant, malformed,
timed-out, or unverifiable evidence falls back generically. Without that port, transaction
URLs keep the same generic read-only behavior as other unsupported families.

## Bounded content windows

Long row-based page content can use `WindowedRows` (or the lower-level
`useAdaptiveContentPageSize`/`useContentWindow` helpers) to render a bounded
slice with hidden-row evidence. Content paging uses `n`/`p` and
terminal-delivered PageUp/PageDown keys; arrow keys remain reserved for menu
navigation.

When `stdout.rows` is available, the window size is derived from terminal
height. Inside `PageRenderer`, that size is terminal height minus a conservative
reserve for the frame, menu, footer, surface-specific static rows, and the
maximum hidden-row indicator rows. Standalone use has no invented page-frame
reserve, so embedders must account for their own surrounding rows explicitly.
Terminal resize re-renders recompute the budget through the stdout stream
supplied to Ink. Tall terminals may use more rows than the old fixed windows;
small terminals are clamped to at least one content row. When rows are
unavailable or invalid (notably non-TTY output and `ink-testing-library`'s
rows-less fake stdout), behavior remains deterministic: 20 rows for generic
`WindowedRows` content and 30 rows for the text/source preview. An explicit
`pageSize` override still selects fixed-size behavior.

This is not exact viewport geometry. Rows are React nodes, so long rows may
wrap to multiple terminal lines; surrounding titles, menu items, metadata, and
footers can wrap too. Indicator rows are conditional but conservatively
reserved, and very short terminals can be smaller than the fixed surrounding
UI. Ink broadcasts keyboard input to every input hook, so current pages are
designed around at most one paged content window per page.
