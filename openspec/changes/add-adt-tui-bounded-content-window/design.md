# Design — Bounded Content Window for TUI Pages

## Interaction model

Menu navigation owns the arrow keys exactly as before (`↑`/`↓` select menu items, `Enter` activates). Content paging uses orthogonal keys so there is no conflict and no modal state:

- `n` / `PageDown` — page content window forward by one page
- `p` / `PageUp` — page content window backward by one page

Ink 5 exposes real `key.pageUp`/`key.pageDown` booleans (verified against the installed `ink@5.1.0` type definitions), so these are genuine key capabilities, not assumptions. `n`/`p` remain primary because many terminals intercept PageUp/PageDown for scrollback before the application ever sees them.

## Windowing math

Pure functions in `lib/content-window.tsx`:

- `clampWindowOffset(offset, total, pageSize)` — normalizes onto aligned page starts and clamps into the valid page range; final partial content forms a short final page instead of an overlapping end-aligned page.
- `pageWindowOffset(offset, total, pageSize, direction)` — one aligned page step, clamped.
- `contentWindow(total, offset, pageSize)` — returns `[start, end)` for slicing.

The window is row-based, not terminal-line-based: a row is one React node. Rows with long text may visually wrap to multiple terminal lines; the window bounds the number of rows, not exact terminal height. This is a deliberate, documented approximation — Ink in unit tests has no reliable viewport, so the default page size is fixed at 20 rows rather than adaptive.

## Components

- `useContentWindow(totalRows, pageSize?)` — hook owning offset state and `useInput` paging. Re-clamps on every render so content that shrinks cannot leave the window stranded out of range; paging state updates use the clamped visible start as their baseline so the next keypress is not a perceived no-op after a shrink.
- `WindowedRows({ rows, pageSize? })` — renders the visible slice with evidence lines: `↑ N more rows` above and `↓ N more rows · [n] next page [p] previous page` below. When all rows fit, no indicators render.

Window math is exported as public library surface and therefore validates its inputs: totals must be non-negative safe integers, page sizes positive safe integers, and offsets safe integers. Invalid caller input fails fast rather than producing negative, fractional, or accidentally empty slices.

Assumption: at most one `WindowedRows`/paged window per page, because Ink broadcasts input to every `useInput` hook. This matches current page shapes (MSAG message list, single text preview).

## Integrations

- MSAG typed page: message rows are built as a keyed React-node array and rendered through `WindowedRows`. The content component itself is keyed by object URL so paging state cannot transfer between objects during navigation. Metadata fields above the list stay static.
- `_TextPreview`: refactored onto `useContentWindow`; for content longer than one window the footer format (`lines X–Y of N · [n] next page [p] previous page`) is preserved, while short content omits inactive paging controls. Offsets remain aligned to page multiples as before, so backward paging does not overlap rows after a short final page.
