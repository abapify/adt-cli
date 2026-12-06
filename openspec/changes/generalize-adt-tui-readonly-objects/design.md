# Design — Generalize Read-only ADT Object Coverage

## Content-kind boundary

ADT responses are heterogeneous and the current `fetch` abstraction returns body text without a content-type header. The parser therefore classifies payload shape conservatively:

- leading `<` → XML hypermedia/metadata parser;
- leading `{`/`[` with valid JSON → JSON payload projection;
- everything else → plain-text payload.

This prevents source text from being misparsed as XML while preserving the existing hypermedia extraction path.

## Generic coverage model

The endpoint matrix is a recognition layer, not a support boundary. It names the object families already exposed by the CLI (`CLAS`, `INTF`, `PROG`, `INCL`, `FUGR`, DDIC types, CDS/RAP types, MSAG, TRAN, ENHO/ENHS, XSLT). Unknown or not-yet-mapped types still render through the same generic fallback, so adding a row improves labeling but is not required for basic reachability.

## Source inspection

Plain-text responses render as a paginated read-only source viewer with line numbers. Pagination is local UI state and does not alter navigation or fetch behavior.
