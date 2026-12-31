/**
 * Outbound HTTP/WebSocket client-failure diagnostics boundary, MCP side
 * (upstream issue https://github.com/abapify/adt-cli/issues/230, bead
 * adt-rr0t).
 *
 * Issue #230 asks for an MCP tool (next to the CLI command) that queries
 * SAP-side client/ICM diagnostics for failed outbound HTTP/WebSocket client
 * connections. The researched verdict — full evidence table in
 * packages/adk/docs/diagnose-boundaries/outbound-http-ws-failures.md — is that
 * no read-only ADT resource serves that evidence, so no tool may be
 * registered. The read-only runtime diagnostics that DO exist must stay
 * registered: `get_short_dumps` (short dumps, /sap/bc/adt/runtime/dumps) and
 * `get_traces` (ABAP runtime traces, /sap/bc/adt/runtime/traces).
 *
 * The pin is the static scope catalogue — every registered tool has exactly
 * one entry — so registering any ICM/HTTP-log/WebSocket diagnostics tool
 * without re-evaluating the boundary fails loudly.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  MCP_TOOL_SCOPE_CATALOGUE,
  type McpOperationClass,
  type McpToolScope,
} from '../src/lib/tools/scope-catalogue';

/** Static operation class for a catalogue key, undefined for dynamic scopes. */
function staticOperationClass(key: string): McpOperationClass | undefined {
  const scope: McpToolScope | undefined = MCP_TOOL_SCOPE_CATALOGUE[key];
  return scope && 'operationClass' in scope ? scope.operationClass : undefined;
}

describe('outbound HTTP/WS diagnostics MCP boundary (issue #230)', () => {
  it('keeps the existing runtime-diagnostics read tools registered', () => {
    assert.equal(staticOperationClass('get_short_dumps'), 'read');
    assert.equal(staticOperationClass('get_traces'), 'read');
  });

  it('registers the runtime-diagnostics family as exactly the two implemented tools', () => {
    // A bare negative regex is evadable: a bogus `get_http_client_log` matches
    // none of icm|http.?log|websocket|handshake. The pin is the exact set:
    // every catalogue key whose name carries a runtime-diagnostics noun (dump,
    // trace, log, http, websocket, icm, handshake, diagnose, outbound at a word
    // boundary) must be one of the two keys the implementation registers for
    // the `adt diagnose` family — anything else fails here and forces a
    // re-evaluation of packages/adk/docs/diagnose-boundaries/
    // outbound-http-ws-failures.md. Only the exact key `gcts_log` is excluded —
    // gCTS repository logs are a different family (/sap/bc/cts_abapvcs), not
    // runtime diagnostics — and NOT the whole `gcts_` prefix: a bogus
    // `gcts_outbound_http_trace` must still hit this pin.
    const familyPattern =
      /(^|_)(dumps?|traces?|log|http|websocket|icm|handshake|diagnos|outbound)/i;
    const family = Object.keys(MCP_TOOL_SCOPE_CATALOGUE)
      .filter((key) => key !== 'gcts_log')
      .filter((key) => familyPattern.test(key))
      .sort();
    assert.deepEqual(family, ['get_short_dumps', 'get_traces']);
  });
});
