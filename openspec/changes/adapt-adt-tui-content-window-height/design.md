# Design — Adaptive Terminal-Height TUI Content Windows

## Installed Ink facts

The implementation is based on the installed dependencies, not assumed APIs:

- `ink@5.1.0` exports `useStdout`, which returns the stdout stream supplied to Ink's `render()`.
- Ink's own renderer reads `stdout.rows` when deciding whether output exceeds the terminal (`build/ink.js`), so `rows` is the truthful terminal-height source when it exists.
- `ink-testing-library@4.0.0` creates a fake stdout exposing `columns` but no `rows`. Its fake stdout is an `EventEmitter`, so controlled tests can both inject `rows` and emit `resize`. Its `render()` performs the first render before callers can mutate that object, so controlled-row tests inject `rows` after the initial render and force a rerender when testing `PageRenderer` directly. When no injection occurs, missing `rows` exercises the deterministic fallback path.

## Layout budget seam

A small shared viewport-budget module owns the row-budget calculation and a React context through which `PageRenderer` publishes the rows reserved by framework chrome. This avoids duplicating frame constants in every page while keeping the arithmetic pure and testable.

The structural `PageRenderer` reserve is 9 rows plus the bounded menu row budget:

- outer vertical padding: 2 rows
- bordered one-row header plus its bottom margin: 4 rows
- content bottom margin: 1 row
- footer top margin plus one footer row: 2 rows

The menu budget uses the actual menu length and the existing 15-row menu window. Menus longer than the window reserve visible menu rows plus the maximum hidden-menu indicator rows they can display. This is intentionally conservative: it does not change as selection moves.

The reserve is a bounded approximation, not exact viewport geometry. Long titles, menu labels, metadata, source lines, or footer text can wrap; width-dependent wrapping is outside this change.

## Adaptive calculation

`resolveAdaptiveContentPageSize(terminalRows, reserveRows, fallbackPageSize)` is pure:

1. If `terminalRows` is not a positive safe integer, return `fallbackPageSize`.
2. Otherwise subtract `reserveRows` from `terminalRows`.
3. Clamp the result to at least one row.
4. Do not cap the result at the fallback; tall terminals may use more rows.

Reserve and fallback inputs are validated as meaningful safe integers. Missing/invalid terminal rows are a normal environment condition and therefore fall back rather than throwing.

`PageRenderer` reads `useStdout().stdout.rows` and publishes it in the viewport-budget context together with the frame/menu reserve. Keeping the row count in context is necessary for truthful resize behavior: page content elements are often referentially stable across navigation state renders, so a raw mutable stdout read inside a child could be skipped by React element bailout. A changed context value invalidates consuming window components.

`useAdaptiveContentPageSize()` combines the frame reserve and terminal rows from context with the caller's surface-specific reserve and calls the pure resolver. Standalone use outside `PageRenderer` falls back to the local `useStdout().stdout.rows` value with no invented frame reserve. Because the value is read during render and propagated through context, the `App` resize listener's forced re-render recomputes it. That listener is attached to the stdout stream supplied to Ink, not hard-coded `process.stdout`, so custom or test stdout streams follow the same resize path. Ink also listens to stdout resize for its own render pass; the application-level re-render is still required because row count is input to React rendering.

## Surface reserves

Window chrome reserves two rows for the maximum above/below hidden-row evidence lines. They are conditional in practice, so first and final pages can leave one row unused; this is deliberate conservative budgeting.

- MSAG message list: 8 surface rows (up to seven metadata rows plus the `Messages:` heading) + 2 window-chrome rows. The metadata count is a conservative structural maximum because individual empty metadata fields are omitted.
- `_TextPreview`: 1 margin row + 2 window-chrome rows, plus enclosing rows supplied by its caller. `GenericPage` supplies 1 row for its URL line and 1 additional row when it renders recognized object-endpoint metadata.

These reserves differ because the surfaces differ; neither is presented as universal or exact.

## Compatibility and interaction semantics

The existing fixed-size behavior remains available when a page size is passed. During this pre-1.0 slice the window math inputs are object-shaped (`{ offset, total, pageSize }`, `{ total, offset, pageSize? }`, and `{ totalRows, pageSize? }`) so multiple numeric dimensions cannot be transposed accidentally. Adaptive behavior is layered in a separate hook and used by `WindowedRows` when no explicit `pageSize` override is supplied. `_TextPreview` keeps 30 lines as its fallback for unavailable terminal rows; generic `WindowedRows` keeps 20 rows as its fallback.

All existing window math is unchanged: aligned page starts, clamping after row-count changes, `n`/`p` and PageUp/PageDown input, hidden-row evidence, validation, and URL-keyed MSAG state. Rows remain React nodes rather than measured terminal lines. The one-paged-window-per-page limitation remains because Ink broadcasts input to every `useInput` hook.
