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
  useContentWindow,
  contentWindow,
  clampWindowOffset,
  pageWindowOffset,
  DEFAULT_CONTENT_PAGE_SIZE,
  type ContentWindow,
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

## Bounded content windows

Long row-based page content can use `WindowedRows` (or the lower-level
`useContentWindow` helpers) to render a bounded slice with hidden-row evidence.
Content paging uses `n`/`p` and terminal-delivered PageUp/PageDown keys; arrow
keys remain reserved for menu navigation. The default is a deterministic
20-row window rather than adaptive terminal-height layout. Rows are React
nodes, so long rows may still wrap to multiple terminal lines. Ink broadcasts
keyboard input to every input hook, so current pages are designed around at
most one paged content window per page.
