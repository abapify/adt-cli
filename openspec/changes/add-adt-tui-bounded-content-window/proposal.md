# Proposal — Bounded Content Window for TUI Pages

## Why

Typed TUI pages such as the message-class (MSAG) page render long content as one unbounded React node. On real terminals this pushes the menu and footer outside the viewport, making the page unusable for large objects. Menu rows already window (`menuWindow`/`ScrollableMenu`); page content does not. Every typed page inventing its own slicing math does not scale.

## What changes

- Add a shared bounded content-window abstraction (`content-window` module) with pure, unit-testable window math plus a reusable `WindowedRows` component that renders a fixed-size row window with visible hidden-row evidence (`↑ N more rows` / `↓ N more rows`).
- Keyboard paging uses `[n]`/`[p]` (consistent with the existing text preview) and Ink-supported `pageUp`/`pageDown` keys. Arrow keys remain exclusively owned by menu navigation; content scrolling does not steal or alter menu navigation semantics.
- Adopt the abstraction in the MSAG typed page message list and refactor the generic text/source preview (`_TextPreview`) onto the same window math, keeping its footer contract.
- The window size is a fixed, deterministic default (20 rows). Ink cannot reliably know terminal layout in pure unit tests; adaptive terminal-height layout is explicitly out of scope.

## Scope boundaries

This slice is read-only windowing. It does not implement adaptive terminal-height layout, horizontal scrolling, multi-window pages, or per-row height measurement (long rows may visually wrap). It does not restructure typed pages beyond integrating the shared window in MSAG content and the text preview. Other typed pages can adopt `WindowedRows` incrementally in follow-ups.
