# Harden MCP HTTP admission controls

## Why

The standalone Streamable HTTP transport currently accepts JSON request bodies
up to a fixed multi-megabyte in-memory limit and does not reject compressed
request encodings before parsing. That leaves chunked uploads able to allocate
more memory than the operator intended and makes the uncompressed size limit
meaningless when transfer decoding is involved. HTTP responses also lack a
consistent browser-security baseline even though the endpoint can be exposed
through shared remote deployments.

## What changes

- Add a configurable maximum uncompressed MCP JSON request body size with a
  100 KiB default and a 16 MiB hard ceiling.
- Resolve the value in this precedence order: explicit server option, CLI
  flag, environment variable, then default. Empty, malformed, non-integral,
  zero, negative, non-finite, or over-ceiling values fail startup.
- Reject non-identity `Content-Encoding` request bodies with HTTP 415 before
  body parsing because uncompressed size cannot be enforced safely after
  implicit decompression.
- Count bytes while streaming, including chunked bodies; reject over-limit
  bodies with a deterministic JSON HTTP 413 that states the byte limit and
  never echoes request payload bytes.
- Early admission rejections (streaming or declared over-limit 413,
  non-identity `Content-Encoding` 415) close the connection with an explicit
  `Connection: close` response instead of leaving a paused ambiguous
  keep-alive upload behind; fully-consumed in-cap JSON parse errors keep
  normal keep-alive semantics.
- Apply an always-on baseline set of browser/security response headers across
  MCP success and error responses, health, CORS outcomes, and session/SSE
  responses without changing CORS or SSE semantics.

## Impact

This slice hardens HTTP admission and response headers only. It does not add
hosted governance, per-user quotas, BTP validation, central audit, SAP-bound
concurrency control, or live SAP/BTP verification.
