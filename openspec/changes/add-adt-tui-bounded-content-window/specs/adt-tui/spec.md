# Spec — ADT TUI Bounded Content Window

## ADDED Requirements

### Requirement: bounded windowing of long page content

The TUI SHALL render long typed-page content through a shared bounded window abstraction instead of one unbounded React node, and SHALL display visible evidence of hidden rows above or below the current window.

#### Scenario: content longer than the window

- **WHEN** typed page content contains more rows than the window page size
- **THEN** only a bounded slice of rows is rendered
- **AND** hidden-row evidence is shown above and/or below the window indicating how many rows are hidden in each direction

#### Scenario: content fits within the window

- **WHEN** typed page content contains no more rows than the window page size
- **THEN** all rows render and no hidden-row indicators are shown

### Requirement: content paging keys do not conflict with menu navigation

The TUI SHALL keep arrow keys exclusively for menu navigation and SHALL page content windows with non-arrow keys (`n`/`p`, plus `pageUp`/`pageDown` where the terminal delivers them).

#### Scenario: arrow key pressed on a page with long content

- **WHEN** the user presses up or down arrow on a page with long windowed content
- **THEN** menu selection moves exactly as before and the content window does not scroll

#### Scenario: paging key pressed

- **WHEN** the user presses `n`/`p` (or `pageUp`/`pageDown`)
- **THEN** the content window pages forward/backward within bounds and never scrolls out of range

#### Scenario: partial final page

- **WHEN** the final page contains fewer rows than the page size
- **THEN** backward paging returns to the preceding aligned page without overlapping rows

### Requirement: message-class page bounds long message lists

The TUI message-class page SHALL render message rows through the shared bounded window.

#### Scenario: message class with many messages

- **WHEN** a message class contains more messages than the window page size
- **THEN** the rendered output shows only a bounded slice of message rows
- **AND** hidden-row evidence appears below (and above once paged) the visible slice

#### Scenario: navigation moves to another object

- **WHEN** the user pages within one message class and then opens or returns to a different object URL
- **THEN** the message window resets to that object's first page instead of carrying over the previous object's offset

### Requirement: bounded window inputs and dynamic row counts

The bounded content-window contract SHALL reject non-integer, negative, or non-positive window inputs that cannot produce a meaningful slice, use aligned non-overlapping page starts, and page relative to the currently visible clamped window when row counts shrink.

#### Scenario: invalid window input

- **WHEN** a caller supplies a negative total, a non-positive page size, or a non-integer total/page size/offset
- **THEN** the window helper fails fast instead of producing a negative, fractional, or empty-by-accident slice

#### Scenario: rows shrink below the current offset

- **WHEN** row count shrinks so the previous offset is outside the valid range
- **THEN** the visible window is clamped into range
- **AND** the next paging input moves relative to that visible clamped window rather than appearing as a no-op
