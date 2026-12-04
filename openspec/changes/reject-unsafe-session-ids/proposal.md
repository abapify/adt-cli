# Reject unsafe session ids

## Why

Authentication session ids are attacker-controlled when they originate from a
BTP service-key `systemid`. File storage currently prevents path escape outside
`~/.adt/sessions`, but a value containing path separators can still resolve to
another session inside that directory and overwrite it.

## What changes

- Validate session ids before session-file path resolution.
- Reject empty/blank ids and ids containing `/`, `\\`, or NUL.
- Add regression coverage for service-key-like crafted ids.

## Impact

This is fail-closed hardening for local session storage. Valid SAP system ids
and ordinary configured destination names are unaffected.
