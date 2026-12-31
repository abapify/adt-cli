/**
 * Outbound HTTP/WebSocket client-failure diagnostics boundary (upstream issue
 * https://github.com/abapify/adt-cli/issues/230, bead adt-rr0t).
 *
 * `adt diagnose` exposes ABAP short dumps (`dumps`) and runtime traces
 * (`traces`). Issue #230 asks for read-only server-side diagnostics for failed
 * OUTBOUND HTTP/WebSocket client connections (ICM trace, handshake log:
 * request target, response status, headers, correlation id). The researched
 * verdict — full evidence table in
 * packages/adk/docs/diagnose-boundaries/outbound-http-ws-failures.md — is that
 * NO read-only ADT resource serves that evidence: the ICM surfaces are
 * host-file/GUI-only, and the ST05 ADT API delivers trace on/off state plus a
 * TMC deep-link, never records.
 *
 * These tests pin the CLI side of the boundary:
 * 1. The diagnose command family exposes exactly `dumps` + `traces` — any new
 *    ICM/HTTP-log/WebSocket subcommand must fail here loudly and force a
 *    re-evaluation of the boundary document.
 * 2. The in-repo discovery capture (the same fixture the boundary doc cites)
 *    contains zero ICM collections and still carries the st05/crosstrace/
 *    runtime-trace surfaces the doc's evidence table is built on. When the
 *    fixture is refreshed from a live system and SAP has grown an ICM surface,
 *    the zero-ICM pin fails and forces the verdict to be revisited.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDiagnoseCommand } from '../../src/lib/commands/diagnose/index';

const DISCOVERY_FIXTURE = path.resolve(
  import.meta.dirname,
  '../../../adt-client/fixtures/sap/bc/adt/core/discovery.xml',
);

function discoveryHrefs(): string[] {
  const xml = readFileSync(DISCOVERY_FIXTURE, 'utf8');
  return [...xml.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
}

describe('adt diagnose outbound HTTP/WS diagnostics boundary', () => {
  it('exposes exactly the dumps and traces subcommands', () => {
    const names = createDiagnoseCommand()
      .commands.map((command) => command.name())
      .sort();
    expect(names).toEqual(['dumps', 'traces']);
  });

  it('registers no ICM/HTTP-log/WebSocket subcommand', () => {
    const forbidden = /icm|http.?log|websocket|handshake/i;
    const offending = createDiagnoseCommand()
      .commands.map((command) => command.name())
      .filter((name) => forbidden.test(name));
    expect(offending).toEqual([]);
  });

  it('discovery capture exposes no ICM or client-log collection', () => {
    // Broadened beyond /icm/i per review: a client-log collection route (the
    // review cited /sap/bc/adt/clientlog — note that no such route appears in
    // public SAP ADT URI-prefix documentation or in this fixture; the pattern
    // is a defensive catch) or any HTTP-log/WebSocket/handshake route must
    // fail this pin too.
    const offenders = discoveryHrefs().filter((href) =>
      /icm|clientlog|http.?log|websocket|handshake/i.test(href),
    );
    expect(offenders).toEqual([]);
  });

  it('discovery capture still carries the ST05 trace state + directory surfaces', () => {
    const hrefs = discoveryHrefs();
    expect(hrefs).toContain('/sap/bc/adt/st05/trace/state');
    expect(hrefs).toContain('/sap/bc/adt/st05/trace/directory');
  });

  it('discovery capture still carries the crosstrace and runtime-trace surfaces named in the doc', () => {
    const hrefs = discoveryHrefs();
    expect(hrefs).toContain('/sap/bc/adt/crosstrace/traces');
    expect(hrefs).toContain('/sap/bc/adt/runtime/traces/abaptraces');
  });
});
