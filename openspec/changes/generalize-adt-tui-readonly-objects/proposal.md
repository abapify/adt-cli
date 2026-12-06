# Proposal — Generalize Read-only ADT Object Coverage

## Why

The first TUI slice proved discovery-driven navigation, but it did not honestly cover object payloads: plain-text source responses were still passed through the XML parser, JSON responses were not modeled, and generic pages had no object-family recognition. As a result the TUI could reach many objects through hypermedia but could not inspect them reliably.

## What changes

- Make response parsing content-kind aware: XML metadata/hypermedia, JSON payloads, and plain-text source are distinct response kinds.
- Render plain-text source as a paginated read-only viewer instead of XML-parsing it.
- Summarize scalar fields from both XML projections and JSON payloads.
- Recognize the existing CLI read-only object endpoint families so generic pages identify the object type being inspected.
- Add regression coverage using real captured class XML and ABAP source fixtures.

## Scope boundaries

This is honest generic read-only coverage, not typed per-object feature parity. It does not implement write actions, object-specific editors, or semantic operations for every type. Unknown ADT object types remain covered through the generic hypermedia/text/JSON fallback even when they are not yet named in the endpoint recognition matrix.
