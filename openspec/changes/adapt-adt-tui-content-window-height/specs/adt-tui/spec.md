# Spec — Adaptive Terminal-Height TUI Content Windows

## ADDED Requirements

### Requirement: terminal-height-aware content window sizing

When terminal row count is available, bounded TUI content windows SHALL size their visible row count from that terminal height after reserving rows for the surrounding page frame, menu, footer, page-specific static content, and paging-indicator chrome. The calculation SHALL be deterministic, bounded below by one visible content row, and SHALL NOT claim exact terminal-line fit.

#### Scenario: smaller terminal than the fallback window

- **WHEN** the terminal row count is available and is smaller than the fixed fallback budget can fit after surrounding UI rows are reserved
- **THEN** the content window uses fewer rows than the fallback window

#### Scenario: larger terminal than the fallback window

- **WHEN** the terminal row count is available and leaves more usable rows than the fallback window after surrounding UI rows are reserved
- **THEN** the content window may use the additional rows instead of remaining capped at the fallback size

#### Scenario: terminal rows unavailable or invalid

- **WHEN** the terminal row count is unavailable, non-numeric, or not a positive safe integer (for example in a non-TTY unit-test stdout)
- **THEN** the content window uses its documented deterministic fallback row count

### Requirement: resize recomputes the content row budget

The TUI SHALL recompute adaptive content-window sizes through the resize-triggered render path when terminal dimensions change. The resize listener SHALL use the stdout stream supplied to Ink rather than assuming `process.stdout`, so custom or test stdout streams follow the same path.

#### Scenario: terminal height changes while a long page is visible

- **WHEN** a terminal resize causes the application to re-render a page with windowed content
- **THEN** the content window size is recalculated from the current terminal row count
- **AND** the existing offset clamping keeps the visible window in range if the row budget changes

### Requirement: surfaces carry honest layout reserves

Windowed surfaces SHALL declare surface-specific reserves for static rows around their content rather than pretending one reserve is exact for every page. When a reusable windowed component is embedded in a page with additional static rows, the embedding page SHALL supply those rows to the budget.

#### Scenario: message-class page uses its own reserve

- **WHEN** the MSAG message list is windowed adaptively
- **THEN** the reserve accounts for the shared page frame and the message-class metadata and section heading around the list

#### Scenario: text preview uses its own reserve

- **WHEN** the text/source preview is windowed adaptively
- **THEN** the reserve accounts for the shared page frame, the preview's own vertical spacing, and static enclosing generic-page rows such as the URL and object-endpoint rows

### Requirement: adaptive sizing preserves bounded-window interaction semantics

Adaptive sizing SHALL preserve the existing bounded-window behavior contract: aligned non-overlapping page starts, `n`/`p` plus terminal-delivered PageUp/PageDown paging, arrow keys exclusively for menu navigation, hidden-row evidence, input validation, and URL-keyed MSAG window state.

#### Scenario: paging after adaptive sizing

- **WHEN** long content is adaptively windowed and the user pages forward or backward
- **THEN** row paging remains aligned and non-overlapping
- **AND** hidden-row evidence continues to describe rows hidden above and below the visible slice

#### Scenario: rows visually wrap

- **WHEN** a React row or surrounding label wraps to multiple terminal lines
- **THEN** the implementation still budgets React rows rather than exact terminal lines
- **AND** documentation does not claim exact viewport fit

### Requirement: at most one adaptive paged window per page

The adaptive sizing contract SHALL retain the current one-paged-window-per-page limitation because Ink broadcasts keyboard input to every input hook.

#### Scenario: page contains windowed content

- **WHEN** a page uses an adaptive content window
- **THEN** that page is designed around at most one paged content window so paging input has an unambiguous target
