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

  it('registers no ICM/HTTP-log/WebSocket diagnostics tool', () => {
    const forbidden = /icm|http.?log|websocket|handshake/i;
    const offending = Object.keys(MCP_TOOL_SCOPE_CATALOGUE).filter((key) =>
      forbidden.test(key),
    );
    assert.deepEqual(offending, []);
  });
});
