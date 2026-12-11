# adt-mcp – Agent Guide

This document covers the internal architecture, conventions, and extension patterns for the `@abapify/adt-mcp` package. Read it before adding or modifying tools.

---

## What This Package Is

`adt-mcp` is a [Model Context Protocol](https://modelcontextprotocol.io/) server that bridges MCP clients (AI assistants, IDEs) to SAP ABAP Development Tools (ADT) via the same typed contracts used by `adt-cli`. It is a **thin MCP adapter** — all business logic lives in `@abapify/adt-client`, `@abapify/adt-contracts`, and the domain packages.

---

## Directory Layout

```
packages/adt-mcp/
├── src/
│   ├── bin/
│   │   ├── adt-mcp.ts          # stdio transport entry-point
│   │   └── adt-mcp-http.ts     # Streamable HTTP transport entry-point
│   ├── lib/
│   │   ├── server.ts           # createMcpServer() factory
│   │   ├── types.ts            # ConnectionParams, ToolContext
│   │   ├── http/               # HTTP transport — server, auth, CORS, OIDC,
│   │   │                       # multi-system registry
│   │   ├── session/            # registry.ts, changeset.ts, types.ts —
│   │   │                       # session-scoped state for HTTP transport
│   │   ├── tools/
│   │   │   ├── index.ts        # registerTools() – wires all tools
│   │   │   ├── shared-schemas.ts  # connectionShape (Zod, reused by all tools)
│   │   │   ├── utils.ts        # extractObjectReferences, resolveObjectUriFromType
│   │   │   ├── <tool-name>.ts  # one file per tool
│   │   │   └── ...
└── tests/
    └── integration.test.ts     # integration tests (Vitest + mock server)
```

---

## Key Invariants

### 1. One file per tool

Each MCP tool lives in `src/lib/tools/<tool-name>.ts` and exports a single `register<ToolName>Tool(server, ctx)` function. Registration is wired in `tools/index.ts`.

### 2. Machine-readable indirect registration

When a thin tool is registered through a config object or data-driven definitions table rather than a direct `server.tool('name', ...)` literal, use literal `toolName` / `toolDescription` properties for the registered name and description. `docs-sync` structural checks and stub generation rely on that convention; arbitrary `name` properties are not a registration contract.

### 3. Schema-based serialisation – no manual XML

Request bodies and response parsing **must** go through the typed schemas in `@abapify/adt-schemas`. The `@abapify/adt-client` adapter calls `schema.build()` / `schema.parse()` automatically when a contract is used.

**Correct:**

```typescript
// body: ObjectReferencesBody (typed against adtcore schema)
await client.adt.activation.activate.post(params, body);
```

**Wrong:**

```typescript
// ❌ manual XML string + third-party parser
const xml = `<adtcore:objectReferences ...>`;
const parsed = new XMLParser().parse(rawXml);
```

If a required endpoint has no contract yet, add one to `@abapify/adt-contracts` first.

### 4. No external XML parser dependency

`fast-xml-parser`, `xml2js`, and similar libraries must not be used. The XSD→schema→contract pipeline handles all XML.

### 5. Tool surfaces: facade is the default

The absent/default tool surface is the canonical intent-based `facade`: `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`. Fine-grained tools are the explicit advanced `full` surface; `both` is transitional/debug. `hyperfocused` is an explicit opt-in low-discovery-cost surface registering exactly one universal `sap` tool. Explicit server options win over `MCP_TOOL_SURFACE`, and invalid values fail startup. Registration ownership stays in `tools/index.ts`; do not duplicate surface-selection logic in callers. Embedded consumers that call exact fine-grained tool names must select `full` or `both` explicitly.

Hyperfocused `sap` multiplexes only implemented canonical facade actions with fully qualified identities such as `sap_read.source`. Its public schema is intentionally compact; the registered Zod seam canonicalizes the action and applies the corresponding canonical facade input validation before write-safety interception or handler dispatch. Dispatch reuses exported facade `execute*Action` implementations and canonical write-safety identity (`sap_write.delete_object`, not `sap`). Do not weaken this into generic untyped dispatch. Destination/scoped execution is unsupported and must fail fast until implemented completely.

### 6. Two transports, two state models

The server supports **stdio** and **Streamable HTTP**. They share every tool handler but differ in state:

- **stdio** — stateless, connection-per-call. Each tool call constructs a fresh `AdtClient` from the arguments and no state persists across calls. This preserves the original invariant.
- **Streamable HTTP** — session-scoped state. Each MCP session (`Mcp-Session-Id`) owns a cached `AdtClient`, a lock registry, and an optional active changeset. State is cleaned up on session close (explicit `DELETE /mcp`, the session-disconnect operation for the selected surface, or idle TTL). Across sessions and processes no state persists; credentials are never written to disk.

Source of truth for the exact scenarios: [`openspec/changes/add-mcp-http-transport/specs/adt-mcp/spec.md`](../../openspec/changes/add-mcp-http-transport/specs/adt-mcp/spec.md). Do not duplicate the spec here.

### 7. All tools return JSON text

Every tool handler returns:

```typescript
{
  content: [{ type: 'text', text: JSON.stringify(result, null, 2) }];
}
```

or on error:

```typescript
{ isError: true, content: [{ type: 'text', text: 'Descriptive error message' }] }
```

### 8. Zod for input validation

All tool inputs are declared with `z.string()`, `z.number()`, etc. The shared `connectionShape` (from `shared-schemas.ts`) is spread into every tool's schema.

### 9. Write safety is enforced at registration

Every tool registered through `registerTools` is wrapped by the write-safety
adapter in `src/lib/tools/write-safety.ts`. The default server posture is
read-only-safe: exact inventoried mutations are denied before the original
handler runs. When adding or renaming a tool, keep the scope catalogue, the
shared write-safety inventory binding, and any exact argument mapping in that
adapter in sync. Do not bypass the wrapper or implement a parallel per-tool
policy check.

`denyActions` production validation is surface-aware: canonical
`createMcpServer`, direct `registerTools`, and HTTP listener startup reject a
catalogued operation that the resolved `full`/`facade`/`both`/`hyperfocused`
surface cannot serve. The low-level `writeSafetyServer` wrapper intentionally has no surface
parameter and does not perform that validation; do not invent a fake surface
there. Embedders composing low-level primitives must use the production
boundaries or validate against their actual registry themselves.

---

## Adding a New Tool

### Step 1 – Check if a contract exists

Look in `packages/adt-contracts/src/adt/` for the relevant domain. If the endpoint you need is missing, add a contract first following the existing patterns (see `adt-contracts/AGENTS.md`).

### Step 2 – Create the tool file

```typescript
// src/lib/tools/my-new-tool.ts
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { connectionShape } from './shared-schemas';

export function registerMyNewTool(server: McpServer, ctx: ToolContext): void {
  server.tool(
    'my_new_tool',
    'One-line description shown to the AI client',
    {
      ...connectionShape,
      myParam: z.string().describe('What this parameter does'),
    },
    async (args) => {
      try {
        const client = ctx.getClient(args);
        const result = await client.adt.someNamespace.someEndpoint(
          args.myParam,
        );
        return {
          content: [
            { type: 'text' as const, text: JSON.stringify(result, null, 2) },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text' as const,
              text: `My new tool failed: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
        };
      }
    },
  );
}
```

### Step 3 – Register in tools/index.ts

```typescript
import { registerMyNewTool } from './my-new-tool';

function registerFineGrainedToolDefinitions(
  server: McpServer,
  ctx: ToolContext,
): void {
  // ... existing fine-grained tools
  registerMyNewTool(server, ctx);
}

// registerTools(..., toolSurface = 'facade') owns full/facade/both selection.
```

### Step 4 – Add mock fixture and integration test

The mock server lives in the private `@abapify/adt-fixtures` package
(devDependency — never published).

1. Add a fixture response/route in `packages/adt-fixtures` (`matchRoute`)
2. Add a `describe` block in `tests/integration.test.ts`

### Step 5 – Update README and feature parity table

Update `README.md` with the new tool's parameters and return shape, and update the **Feature Parity Map** table.

---

## Object URI Resolution

Most tools that target a specific object use `resolveObjectUriFromType()` first (zero-network, type-based), then fall back to `quickSearch`:

```typescript
let objectUri = args.objectType
  ? resolveObjectUriFromType(args.objectType, args.objectName)
  : undefined;

if (!objectUri) {
  const searchResult =
    await client.adt.repository.informationsystem.search.quickSearch({
      query: args.objectName,
      maxResults: 10,
    });
  const match = extractObjectReferences(searchResult).find(
    (o) => String(o.name ?? '').toUpperCase() === args.objectName.toUpperCase(),
  );
  if (!match?.uri) return notFoundError(args.objectName);
  objectUri = match.uri;
}
```

`resolveObjectUriFromType` lives in `utils.ts` and covers the most common SAP object types (PROG, CLAS, INTF, FUGR, DEVC, TABL, DOMA, DTEL, TTYP). Extend it if you need to handle new types.

---

## Lock Protocol (update_source)

Source writes follow the SAP ADT security-session lock protocol via `@abapify/adt-locks`:

```
1. createLockService(client).lock(objectUri, { transport })  → lockHandle
2. PUT source to  objectUri/source/main?lockHandle=...
3. createLockService(client).unlock(objectUri, { lockHandle })
```

Always unlock in a `finally`-equivalent catch block to avoid stuck locks. On the HTTP transport the session lock registry acts as the safety net — on session close every still-held lock is released before the SAP security session is destroyed.

---

## Transports

| Entry-point           | Transport        | Selected when                                         |
| --------------------- | ---------------- | ----------------------------------------------------- |
| `bin/adt-mcp.ts`      | stdio (JSON-RPC) | Default.                                              |
| `bin/adt-mcp-http.ts` | Streamable HTTP  | Always runs the HTTP server on `--port` / `MCP_PORT`. |

Legacy MCP-over-SSE is deliberately not supported; the HTTP code path answers `POST /mcp`, `GET /mcp`, and `DELETE /mcp` only.

User-facing deployment documentation: [`docs/deployment/mcp-http.md`](../../docs/deployment/mcp-http.md).

---

## Session registry + changesets (HTTP transport only)

Session-scoped state lives in `src/lib/session/` and is owned by the HTTP server:

- `registry.ts` — maps `Mcp-Session-Id` → cached `AdtClient`, lock registry, optional active changeset. Idle TTL eviction is driven by the `--ttl` flag.
- `changeset.ts` — transactional batch used by the `changeset_*` tools. Pending operations are executed in order on `changeset_commit`; `changeset_rollback` discards them and releases any locks taken while building the batch.
- `types.ts` — shared interfaces.

On session close (`DELETE /mcp`, `sap_admin` action `disconnect` in the facade surface or fine-grained `sap_disconnect` in explicit `full`/`both`, or TTL expiry) the server releases every lock, DELETEs the SAP security session, and drops the cached client. Partial failures are logged but do not abort the remaining cleanup steps.

---

## Auth modes (HTTP transport only)

`src/lib/http/auth.ts` implements four mutually-exclusive modes selected from CLI flags / env:

| Mode     | Selected when                                        | Check                                                                                                  |
| -------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `none`   | no auth flags                                        | none; logs a warning if the server is not bound to loopback.                                           |
| `bearer` | `--auth-token` or `MCP_AUTH_TOKEN`                   | `Authorization: Bearer <token>` compared with `crypto.timingSafeEqual`.                                |
| `proxy`  | `--trust-forwarded-auth` or `TRUST_FORWARDED_AUTH=1` | Require `x-forwarded-user`. Additional hints collected from `x-forwarded-email`, `x-forwarded-groups`. |
| `oauth`  | `--oauth-issuer` / `OAUTH_ISSUER`                    | OIDC JWT validation via `src/lib/http/oauth.ts` (Okta / Entra ID / Cognito / …).                       |

The spec enumerates the expected behaviour of each mode — keep the implementation and the spec in sync rather than forking documentation here.

---

## Mock Server

`createMockAdtServer()` is imported from `@abapify/adt-fixtures` in tests
(`tests/*.test.ts`). It starts an in-process `http.Server` on a random
port, returns a fresh random CSRF token per instance, and routes requests
via `matchRoute(method, url)` in the fixtures package.

To add a new endpoint to the mock:

1. Add the fixture + `if` branch in `matchRoute()` in
   `packages/adt-fixtures`
2. Add the corresponding `describe` + `it` in `tests/*.test.ts`

---

## Build & Verify

```bash
bunx nx build adt-mcp      # tsdown build
bunx nx typecheck adt-mcp  # tsc --noEmit
bunx nx lint adt-mcp       # ESLint
bunx nx test adt-mcp       # integration tests (Vitest)
bunx nx format:write       # Prettier (run before every commit)
```

---

## Dependency Rules

`adt-mcp` may depend on:

| Package                     | Purpose                                     |
| --------------------------- | ------------------------------------------- |
| `@abapify/adt-services`     | Shared service functions (see Policy below) |
| `@abapify/adt-client`       | Typed ADT client (contracts + HTTP adapter) |
| `@abapify/adt-contracts`    | ADT endpoint contracts                      |
| `@abapify/adt-schemas`      | Schema types for typed body/response        |
| `@abapify/adt-lint`         | Local ABAP linting + context helper logic   |
| `@abapify/adt-locks`        | Lock/unlock protocol implementation         |
| `@abapify/adt-aunit`        | AUnit domain plugin                         |
| `@abapify/adt-rfc`          | RFC domain plugin                           |
| `@abapify/adt-plugin-*`     | Object-type / format plugins                |
| `@modelcontextprotocol/sdk` | MCP server primitives                       |
| `zod`                       | Input validation                            |

## Dependencies policy: MCP wraps shared services

**MCP is a thin MCP-transport adapter over the shared service layer**
(`@abapify/adt-services`). This is a deliberate architectural decision — see
the _MCP ↔ CLI Coupling_ section in `.agents/repo-guide.md` for the
rationale.

Concrete consequences for this package:

- **Do** import service functions from `@abapify/adt-services` instead of
  re-implementing them. If logic exists in a CLI command, a tool handler
  here should delegate to the same service — never fork it. (`adt-cli`
  re-exports the same services for backwards compatibility, but depend on
  `adt-services` directly.)
- **Do** depend on domain plugin packages (`@abapify/adt-aunit`,
  `@abapify/adt-rfc`, `@abapify/adt-plugin-abapgit`, …) when a tool needs
  their object handlers. These are the same plugins the CLI uses.
- **Do not** depend on `@abapify/adt-cli` at runtime — commands/commander
  are a transport layer and must not be imported from MCP. `adt-cli` is a
  devDependency only, for parity tests.
- **Do not** create a dependency from `adt-services` or `adt-cli` back to
  `adt-mcp` — that would introduce a cycle. The arrow always points
  `adt-mcp → adt-services`.

The parity test harness at
`packages/adt-cli/tests/e2e/parity.*.test.ts` is the source of truth for
CLI ↔ MCP feature parity. Any tool change that isn't exercised by a parity
test is considered incomplete.

It must **not** depend on:

- `fast-xml-parser`, `xml2js`, or any other XML parser (use contracts/schemas)
- Commander/CLI-transport modules from `@abapify/adt-cli` (import services
  only)
