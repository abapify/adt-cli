---
title: REST API and OpenAPI
description: Destination-aware ADT REST sidecar for canonical object reads and bounded operational endpoints, exact endpoint coverage, local authentication, and the generated OpenAPI artifact.
---

# REST API and OpenAPI

`@abapify/adt-server` is a destination-aware sidecar. It exposes a small,
canonical HTTP API; SAP destination details and credential material are
excluded from the public REST contract, and inputs use canonical identities
rather than caller-supplied SAP URIs. The OpenAPI contract is the owned source of truth:
[`packages/adt-server/src/openapi.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/openapi.ts),
with route behavior in
[`request-handler.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/request-handler.ts)
and validation coverage in
[`openapi.test.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/openapi.test.ts).

## OpenAPI artifact

The machine-readable document is OpenAPI 3.1.0. The published files under
`website/static/openapi/` are exported directly from
`openApiDocument` using
[`packages/adt-server/scripts/export-openapi.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/scripts/export-openapi.ts);
Docusaurus copies them unchanged into the static site. The script validates the
source document and both serialized artifacts with `@apidevtools/swagger-parser`
during export; they are not hand-maintained copies. The exact local command from
a full repository checkout is:

```bash
bunx tsx packages/adt-server/scripts/export-openapi.ts
```

CI checks freshness with the same exporter's `--check` mode in
[`ci.yml`](https://github.com/abapify/adt-cli/blob/main/.github/workflows/ci.yml).

- <a href="/openapi/adt-server.openapi.json" download>Download the JSON artifact</a>
- <a href="/openapi/adt-server.openapi.yaml" download>Download the YAML artifact</a>

## Current endpoint coverage

The versioned REST contract currently contains exactly these operations:

| Method and path                                                           | Purpose                                                                                       |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `GET /v1/destinations`                                                    | List accessible safe destination summaries.                                                   |
| `GET /v1/destinations/{destination}/transports`                           | Search normalized transport headers.                                                          |
| `GET /v1/destinations/{destination}/transports/{transport}`               | Read request/task hierarchy.                                                                  |
| `GET /v1/destinations/{destination}/transports/{transport}/objects`       | List canonical transport object references.                                                   |
| `POST /v1/destinations/{destination}/transport-source-manifests`          | Build a metadata-only transport source manifest with opaque source capabilities.              |
| `POST /v1/destinations/{destination}/source-versions:read`                | Read immutable source through an issued capability, under a byte cap.                         |
| `GET /v1/destinations/{destination}/packages`                             | Search packages in bounded pages.                                                             |
| `GET /v1/destinations/{destination}/packages/tree`                        | Read a bounded subtree below a named package root.                                            |
| `GET /v1/destinations/{destination}/packages/{package}/objects`           | List direct objects in one package.                                                           |
| `GET /v1/destinations/{destination}/objects`                              | Search repository objects in bounded pages.                                                   |
| `GET /v1/destinations/{destination}/objects/{type}/{name}`                | Read canonical object metadata and allowlisted relation capabilities.                         |
| `GET /v1/destinations/{destination}/badi/{name}`                          | Read unified classic or enhancement BAdI metadata.                                            |
| `GET /v1/destinations/{destination}/objects/{type}/{name}/source-history` | Read metadata-only source history.                                                            |
| `POST /v1/destinations/{destination}/objects/{type}/{name}/source:read`   | Read bounded current or named object source by canonical identity.                            |
| `POST /v1/destinations/{destination}/atc-runs`                            | Start an ATC analysis run from canonical scope selectors when the broker adapter supports it. |
| `POST /v1/destinations/{destination}/atc-finding-documentation:read`      | Read bounded ATC finding documentation through an issued opaque capability.                   |

The same listener also exposes operational infrastructure outside the
versioned REST contract: `GET /healthz`, `GET /readyz`, `GET /openapi.json`,
`GET /openapi.yaml`, and the separately authenticated `/mcp` endpoint. The
route table is in
[`request-handler.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/request-handler.ts).

POST does not mean object write here. Several reads use POST because they
carry a bounded input document or redeem an opaque capability. ATC is the
explicit operational exception: `POST .../atc-runs` may start analysis jobs on
the target system when supported by the configured broker adapter.

## Run and authenticate locally

Install the sidecar binary, create three independent local REST secrets, and
point the process at a compatible broker. Use absolute file paths:

```bash
npm install -g @abapify/adt-server

SECRETS="$HOME/.local/share/adt-server/secrets"
install -d -m 700 "$SECRETS"
umask 077
openssl rand -hex 32 >"$SECRETS/rest-token"
openssl rand -hex 32 >"$SECRETS/source-capability-secret"
openssl rand -hex 32 >"$SECRETS/page-cursor-secret"

# Store the broker-issued credential in this file before starting.
# Do not reuse the REST bearer token for broker access.

export ADT_BROKER_BASE_URL='https://broker.example.internal'
export ADT_SERVER_BROKER_TOKEN_FILE="$SECRETS/broker-token"
export ADT_SERVER_HOST='127.0.0.1'
export ADT_SERVER_PORT='3002'

# Enable the REST surface explicitly.
export ADT_SERVER_REST_TOKEN_FILE="$SECRETS/rest-token"
export ADT_SERVER_REST_SOURCE_CAPABILITY_SECRET_FILE="$SECRETS/source-capability-secret"
export ADT_SERVER_REST_PAGE_CURSOR_SECRET_FILE="$SECRETS/page-cursor-secret"

adt-server
```

The binary requires a compatible broker endpoint and broker credential file;
it is not a standalone SAP system emulator. The expected broker operations are
implemented by the HTTP broker adapter in
[`broker.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/broker.ts).
Once running, call REST endpoints with the separate REST bearer token:

```bash
{
  printf 'Authorization: Bearer '
  cat "$SECRETS/rest-token"
} >"$SECRETS/authorization-header"

curl \
  -H "@$SECRETS/authorization-header" \
  http://127.0.0.1:3002/v1/destinations
```

REST is fail-closed: without `ADT_SERVER_REST_TOKEN_FILE`, versioned `/v1`
routes are disabled. If REST is enabled, the source-capability and page-cursor
secret files are also mandatory. Bearer verification uses a timing-safe
comparison in
[`rest-auth.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/rest-auth.ts),
and the fail-closed runtime wiring is in
[`rest-runtime.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/rest-runtime.ts).
Broker credentials are for the sidecar's outbound broker access and are not
accepted as inbound REST authentication; see the interface contract in
[`server.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/server.ts)
and the authorization tests in
[`server.test.ts`](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/server.test.ts).

## Security positioning

There is **no ABAP object write surface in the REST API today**: no object
create, update, delete, activation, lock, or transport-write endpoints are in
the OpenAPI document. Reads are canonicalized, bounded, and broker-mediated;
SAP host URLs and credentials are deliberately absent from the public contract. Some canonical metadata may still carry repository relation URIs such as `packageUri`; those values are metadata, not bearerless capabilities, and access remains authenticated and broker-mediated.

This is not positioned as a full REST write gateway, enterprise-ready API
product, validated BTP principal-propagation layer, or production-hardened
edge service. Treat it as an explicitly authenticated operational sidecar and
put deployment-boundary controls around any non-local exposure.
