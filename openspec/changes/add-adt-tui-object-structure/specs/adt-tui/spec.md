# Spec — ADT TUI Object Structure

## ADDED Requirements

### Requirement: typed read-only object structure outline

The TUI SHALL render a typed read-only outline for XML responses whose root is `objectStructureElement`.

#### Scenario: class object structure

- **WHEN** an object structure response contains recursive object structure elements with names, types, and source links
- **THEN** the page displays the root object identity and exposes members as indented read-only outline rows

#### Scenario: member source navigation

- **WHEN** an object structure member links to `./source/main#start=17,6`
- **THEN** navigation targets the object source document without the fragment
- **AND** the source line is retained as display metadata

### Requirement: scrollable long menus

The TUI SHALL keep long page menus navigable within a bounded terminal window.

#### Scenario: outline exceeds viewport

- **WHEN** a page menu contains more items than fit in the menu window
- **THEN** the renderer shows a scrolling window around the selected item with indicators for hidden items above or below
