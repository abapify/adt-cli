# @abapify/adt-client

[![npm](https://img.shields.io/npm/v/%40abapify%2Fadt-client)](https://www.npmjs.com/package/@abapify/adt-client)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/abapify/adt-cli/blob/main/LICENSE)

Minimalistic speci-based ADT client for SAP ABAP Development Tools.

## Install

```bash
npm install @abapify/adt-client
```

## Usage

```ts
import { createAdtClient } from '@abapify/adt-client';

const client = createAdtClient({
  baseUrl: 'https://sap.example.com',
  username: 'DEVELOPER',
  password,
  client: '100',
});

const discovery = await client.fetch('/sap/bc/adt/discovery');
```

## Features

- Contract-driven, fully typed ADT REST client
- Security session, CSRF token, and cookie handling
- Basic, cookie (SSO), and bearer-token authentication

## Transient read retry boundary

Typed contract `GET`/`HEAD` reads invoked through `createAdtClient` receive at
most one automatic retry after SAP HTTP `429` or `503`. RFC 7231
`Retry-After` delta-seconds and HTTP-date values are honored and clamped to 5
seconds; absent or invalid values use a bounded fallback. Writes,
lock/unlock/activation flows, CSRF/security-session handshakes, action-style
GETs (`_action`), mutation-shaped gCTS pull/push/branch-switch GETs, and
other HTTP statuses or network errors are never retried by this automatic
path. SAML re-authentication neither resets nor adds to the one-retry
budget; if SAML re-authentication separately re-dispatches the logical
request, total network attempts can exceed two even though transient retries
remain capped at one.

Raw `client.fetch` does not retry merely because the method is GET. Only pass
`retryTransient: true` for a raw GET/HEAD endpoint you have proven idempotent;
the same write/handshake/action exclusions still apply. The separate
`readTextBounded` API remains explicitly opt-in through `retry.maxAttempts`
and retains its broader bounded transient-read policy. There is no write
replay, circuit breaker, distributed coordination, or live SAP proof implied
by this behavior.

## Documentation

**[adt-cli.netlify.app/sdk/packages/adt-client](https://adt-cli.netlify.app/sdk/packages/adt-client)**

---

Part of [**abapify**](https://github.com/abapify/adt-cli) — open, typed tooling for SAP ABAP Development Tools (ADT): CLI, MCP server, and SDK.
