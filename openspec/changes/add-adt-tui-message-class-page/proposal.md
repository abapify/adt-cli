# Proposal — Typed Read-only Message Class Page

## Why

Message classes are core repository objects with canonical read contracts and fixture evidence. They should render as typed metadata/message lists instead of generic XML.

## What changes

- Add a typed read-only page for `/sap/bc/adt/messageclass/:slug` backed by the canonical `messageClassSchema` exported through contracts.
- Render message-class metadata, package navigation, and individual message rows with documentation/self-explanatory flags.
- Do not invent source/objectstructure links for a non-source object family.

## Scope boundaries

This slice is read-only. It does not implement message editing, documentation editing, translation workflows, activation, or locking. Malformed metadata declines to the generic fallback.
