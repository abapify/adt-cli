## ADDED Requirements

### Requirement: Bounded uncompressed MCP HTTP JSON admission

The Streamable HTTP transport SHALL enforce a configurable maximum
uncompressed JSON request body size for `POST /mcp` before JSON parsing. The
default SHALL be 102400 bytes (100 KiB). Configured values SHALL be positive
safe integers no greater than 16777216 bytes (16 MiB). Precedence SHALL be
server option, CLI flag, `MCP_MAX_REQUEST_BODY_BYTES`, then default. Invalid
explicit values SHALL fail listener startup deterministically.

#### Scenario: Default request cap

- **GIVEN** no explicit server option, CLI flag, or environment override
- **WHEN** the HTTP handler is created
- **THEN** the maximum uncompressed MCP JSON request body size is 102400 bytes

#### Scenario: Explicit server option wins

- **GIVEN** an explicit server option and a different environment value
- **WHEN** the HTTP handler is created
- **THEN** the explicit server option is enforced

#### Scenario: Invalid configuration fails closed

- **WHEN** an effective configured value is empty, non-numeric, non-integral,
  zero, negative, non-finite, or greater than 16777216
- **THEN** handler or CLI startup fails before accepting MCP requests

### Requirement: Streaming over-limit rejection without payload echo

The transport SHALL count request bytes as they stream, including chunked
bodies, and SHALL reject a body as soon as the configured uncompressed byte
limit is exceeded. The server SHALL NOT buffer unbounded request data. The
response SHALL be deterministic JSON with HTTP status 413, SHALL include the
configured byte limit, and SHALL NOT echo request payload bytes or a
payload-derived fragment.

#### Scenario: Chunked body crosses the cap

- **GIVEN** a chunked `POST /mcp` body whose accumulated bytes exceed the
  configured cap
- **WHEN** the server reads the stream
- **THEN** it rejects promptly with HTTP 413 and JSON identifying the byte
  limit without echoing payload content

#### Scenario: Declared over-limit length

- **GIVEN** a `POST /mcp` request declares a `Content-Length` greater than
  the configured cap
- **WHEN** admission is evaluated
- **THEN** it is rejected before JSON parsing with the same deterministic 413
  contract

### Requirement: Early admission rejection closes the connection

Early admission rejections — streaming over-limit 413, declared over-limit
`Content-Length` 413, and non-identity `Content-Encoding` 415 — SHALL carry an
explicit `Connection: close` header. The server SHALL close the underlying
socket after the response even when the client never terminates the request
body, and SHALL NOT reuse such a connection for keep-alive. Fully-consumed
in-cap JSON parse errors SHALL keep normal keep-alive semantics and SHALL NOT
be downgraded to connection close.

#### Scenario: Nonterminating chunked over-limit upload

- **GIVEN** a chunked `POST /mcp` upload that crosses the configured cap and
  never terminates its body
- **WHEN** the server rejects it with HTTP 413
- **THEN** the response carries `Connection: close` and the server closes the
  socket after the response instead of leaving the connection open for
  keep-alive reuse

#### Scenario: Declared over-limit connection semantics

- **WHEN** a declared over-limit `Content-Length` or a non-identity
  `Content-Encoding` request is rejected before the body is read
- **THEN** the deterministic 413 or 415 response carries `Connection: close`
  and the connection is closed after the response

#### Scenario: Fully-consumed parse error keeps keep-alive

- **WHEN** an in-cap uncompressed body is fully consumed and fails JSON parsing
- **THEN** the resulting HTTP 400 error response does not force the connection
  closed and remains eligible for normal keep-alive handling

### Requirement: Encoded request bodies are rejected

The transport SHALL reject `POST /mcp` request bodies carrying a non-identity
content coding with a deterministic JSON HTTP 415 response before parsing.
Empty `Content-Encoding` list members declare no coding and SHALL be treated
as uncompressed. This rejection is required because the implementation does
not decompress request bodies and therefore cannot enforce the configured
uncompressed byte size after decompression.

#### Scenario: gzip request body

- **WHEN** a client sends `Content-Encoding: gzip` to `POST /mcp`
- **THEN** the server responds with HTTP 415 and JSON indicating that only
  identity request encoding is accepted

#### Scenario: empty encoding list member

- **WHEN** a client sends an empty `Content-Encoding` value or empty list
  member without an actual non-identity coding
- **THEN** the request is treated as uncompressed rather than rejected as an
  encoded body

#### Scenario: uncompressed request behavior preserved

- **WHEN** a client sends a normal uncompressed in-cap MCP initialize,
  subsequent session POST, GET, DELETE, or health request
- **THEN** existing transport, session, and health behavior is preserved

### Requirement: Always-on baseline security headers

Every standalone MCP HTTP response SHALL include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Cross-Origin-Opener-Policy: same-origin`, and `Cross-Origin-Resource-Policy: same-origin` across success, error, CORS, session, and health responses without disabling SSE or altering CORS.

#### Scenario: Error response carries baseline headers

- **WHEN** a request receives an authentication, routing, body-admission, or
  method error response
- **THEN** the response carries the full plaintext or HTTPS-appropriate
  baseline header set

#### Scenario: SSE-capable response remains usable

- **WHEN** an MCP response uses Streamable HTTP/SSE semantics
- **THEN** baseline security headers do not replace the SSE content type,
  disable streaming, or remove required CORS exposure headers

### Requirement: HSTS is limited to genuine TLS responses

HTTPS responses SHALL include `Strict-Transport-Security: max-age=15552000`.
Plaintext HTTP responses SHALL NOT include HSTS because the embedded handler
cannot prove an origin-wide HTTPS-only deployment policy from an internal
plaintext socket.

#### Scenario: TLS health response

- **WHEN** a client receives a response over the direct TLS listener
- **THEN** it includes `Strict-Transport-Security: max-age=15552000`

#### Scenario: Plaintext embedded response

- **WHEN** a client receives a response over a plaintext embedded listener
- **THEN** no HSTS header is added by the MCP handler
