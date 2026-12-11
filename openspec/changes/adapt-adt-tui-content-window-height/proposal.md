# Proposal — Adaptive Terminal-Height TUI Content Windows

## Why

The bounded TUI content window introduced for long read-only pages uses fixed row counts. That prevents unbounded output, but it is still not truthful viewport sizing: the `PageRenderer` frame, metadata, menu, paging indicators, and footer all consume terminal rows. On a normal-height terminal a nominally bounded 20-row window can still push the menu or footer outside the visible viewport. This change therefore supersedes the earlier bounded-window proposal's explicit deferral of adaptive terminal-height sizing while preserving its interaction contract.

## What changes

- Size shared content windows from the terminal height reported by Ink's stdout stream after reserving the surrounding rendered UI rows.
- Keep deterministic fallback row counts when `stdout.rows` is unavailable or invalid (notably non-TTY use and `ink-testing-library`'s fake stdout).
- Recompute the row budget when the existing application resize re-render path runs.
- Apply the adaptive path to the MSAG message-list window and `_TextPreview`, using surface-specific reserves because their surrounding content differs.
- Preserve the existing interaction contract: aligned non-overlapping pages, `n`/`p` plus PageUp/PageDown paging, arrow keys reserved for menu navigation, hidden-row evidence, validated inputs, and URL-keyed MSAG state.

## Scope boundaries

This change budgets React rows, not exact wrapped terminal lines. It does not implement horizontal scrolling, per-row height measurement, broader typed-object coverage, multi-window focus management, or a redesign of the TUI layout. Exact viewport fit is not guaranteed because rows and labels can wrap and paging indicators appear conditionally; the implementation is an explicit bounded approximation.
