import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CLI_TYPED_OBJECT_CAPABILITIES,
  MCP_TYPED_OBJECT_CAPABILITIES,
} from './compatibility-capabilities';
import {
  collectCompatibilityMatrix,
  renderCompatibilityMarkdown,
  type CompatibilityMatrix,
} from './compatibility-matrix';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url)).replace(
  /[/\\]$/,
  '',
);

let matrix: CompatibilityMatrix;

type BenchmarkArtifact = {
  comparison: {
    toolCount: { baseline: number; productionFacade: number };
    toolsListResultJsonUtf8Bytes: {
      baseline: number;
      productionFacade: number;
    };
    inputSchemaUtf8Bytes: { baseline: number; productionFacade: number };
    approximateToolsListTokens: {
      baseline: number;
      productionFacade: number;
    };
    canonicalRoundTrips: {
      baselineTotal: number;
      productionFacadeTotal: number;
    };
  };
  hyperfocusedSurface: {
    surface: {
      toolCount: number;
      toolsListResultJson: {
        utf8Bytes: number;
        approximateTokens: { tokens: number };
      };
      inputSchemas: { utf8Bytes: number };
    };
  };
};

function numberEvidence(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

before(() => {
  matrix = collectCompatibilityMatrix(ROOT);
});

function row(type: string) {
  const found = matrix.rows.find((entry) => entry.objectType === type);
  assert.ok(found, `missing row ${type}`);
  return found;
}

describe('compatibility evidence matrix', () => {
  it('uses the union of ADK registrations, official AFF types, and typed TUI routes', () => {
    assert.ok(matrix.rows.length >= 99);
    assert.equal(
      new Set(matrix.rows.map((entry) => entry.objectType)).size,
      matrix.rows.length,
    );
    for (const type of ['CLAS', 'TABL/DS', 'FUGR/FF', 'DRAS', 'TTYP'])
      row(type);
    assert.equal(row('DRAS').fileFormat.aff?.support, 'generic-roundtrip');
    assert.deepEqual(row('DRAS').affTypes, ['DRAS']);
    assert.deepEqual(row('TABL/DS').adtTypes, ['TABL/DS']);
  });

  it('keeps AFF fixture evidence separate from ADT lifecycle support', () => {
    const dras = row('DRAS');
    assert.deepEqual(dras.fileFormat.aff?.evidence, ['fixture']);
    assert.equal(dras.lifecycle.cli.create.state, 'unsupported');
    assert.equal(dras.lifecycle.mcp.create.state, 'unsupported');
    assert.equal(dras.lifecycle.sdk.create.state, 'unsupported');
    assert.match(
      dras.fileFormat.aff?.boundary ?? '',
      /not evidence of ADT create\/read\/write\/delete\/activate/u,
    );
  });

  it('marks live evidence explicitly absent', () => {
    assert.equal(matrix.liveEvidence.status, 'absent-not-validated');
    const evidence = JSON.stringify(matrix.rows);
    assert.equal(evidence.includes('"live"'), false);
  });

  it('reports typed CLI support without turning generic tools into native coverage', () => {
    const clas = row('CLAS');
    assert.equal(clas.lifecycle.cli.read.state, 'native');
    assert.equal(clas.lifecycle.cli.write.state, 'native');
    assert.equal(clas.lifecycle.cli.create.state, 'native');
    assert.equal(clas.lifecycle.cli.delete.state, 'native');
    assert.equal(clas.lifecycle.cli.activate.state, 'native');

    const msag = row('MSAG');
    assert.equal(msag.lifecycle.cli.read.state, 'generic-fallback');
    assert.equal(msag.lifecycle.cli.create.state, 'unsupported');
  });

  it('reports MCP native and generic boundaries conservatively', () => {
    const prog = row('PROG');
    assert.equal(prog.lifecycle.mcp.create.state, 'native');
    assert.equal(prog.lifecycle.mcp.delete.state, 'native');
    assert.equal(prog.lifecycle.mcp.read.state, 'generic-fallback');
    assert.equal(prog.lifecycle.mcp.write.state, 'generic-fallback');
    assert.equal(prog.lifecycle.mcp.activate.state, 'generic-fallback');

    const structure = row('TABL/DS');
    assert.equal(structure.lifecycle.mcp.read.state, 'native');
    assert.equal(structure.lifecycle.mcp.create.state, 'native');
  });

  it('keeps REST limited to its read-only object surface', () => {
    for (const entry of matrix.rows) {
      assert.equal(entry.lifecycle.rest.read.state, 'generic-fallback');
      for (const operation of [
        'write',
        'create',
        'delete',
        'activate',
      ] as const) {
        assert.equal(entry.lifecycle.rest[operation].state, 'unsupported');
      }
    }
  });

  it('distinguishes typed TUI pages from generic fallback', () => {
    assert.equal(row('CLAS').lifecycle.tui.read.state, 'native');
    assert.equal(row('INCL').lifecycle.tui.read.state, 'native');
    assert.equal(row('PROG/I').lifecycle.tui.read.state, 'native');
    for (const type of [
      'DDLS',
      'DCLS',
      'SRVD',
      'BDEF',
      'DOMA',
      'DTEL',
      'TABL',
      'TABL/DS',
      'SRVB',
      'TTYP',
      'XSLT',
      'ENHO/XHH',
    ]) {
      assert.equal(row(type).lifecycle.tui.read.state, 'native');
    }
    assert.equal(row('ENHO').lifecycle.tui.read.state, 'generic-fallback');
    assert.equal(row('CLAS').lifecycle.tui.write.state, 'unsupported');

    const transaction = row('TRAN').lifecycle.tui.read;
    assert.equal(transaction.state, 'native');
    assert.match(transaction.summary, /service-verified metadata\/AFF/u);
    assert.match(transaction.summary, /dialog\/report/u);
    assert.ok(
      transaction.refs.some(
        (ref) =>
          ref.file === 'packages/adt-tui/src/pages/_TransactionPage.tsx' &&
          ref.symbol === 'transactionPage',
      ),
    );
    assert.ok(
      transaction.refs.some(
        (ref) =>
          ref.file === 'packages/adt-tui/src/lib/transaction-evidence.ts' &&
          ref.symbol === 'readVerifiedTransactionEvidence',
      ),
    );
  });

  it('detects explicit ADK activation methods outside the standard base classes', () => {
    for (const type of ['ENHO', 'SRVB']) {
      assert.equal(
        row(type).lifecycle.sdk.activate.state,
        'source-backed-only',
      );
    }
  });

  it('does not let inherited writable structure override explicit read-only ADK types', () => {
    const textPool = row('PROG/PX');
    assert.equal(textPool.lifecycle.sdk.read.state, 'native');
    assert.equal(textPool.lifecycle.sdk.write.state, 'unsupported');
    assert.equal(textPool.lifecycle.sdk.create.state, 'unsupported');
    assert.equal(textPool.lifecycle.sdk.activate.state, 'unsupported');
  });

  it('keeps explicit typed capability evidence markers present', () => {
    const capabilities = [
      ...CLI_TYPED_OBJECT_CAPABILITIES,
      ...MCP_TYPED_OBJECT_CAPABILITIES,
    ];
    for (const capability of capabilities) {
      assert.ok(capability.operations.length > 0, capability.objectType);
      for (const ref of capability.evidence) {
        const file = join(ROOT, ref.file);
        assert.ok(existsSync(file), `${capability.objectType}: ${ref.file}`);
        const source = readFileSync(file, 'utf8');
        assert.ok(
          source.includes(ref.symbol),
          `${capability.objectType}: ${ref.file} lacks ${ref.symbol}`,
        );
      }
    }
  });

  it('keeps comparison benchmark copy aligned with the generated artifact', () => {
    const benchmark = JSON.parse(
      readFileSync(
        join(
          ROOT,
          'packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.json',
        ),
        'utf8',
      ),
    ) as Partial<BenchmarkArtifact> | null;
    const page = readFileSync(
      join(ROOT, 'website/src/pages/comparison.tsx'),
      'utf8',
    );
    const facadeValues: Array<[string, unknown]> = [
      [
        'comparison.toolCount.baseline',
        benchmark?.comparison?.toolCount.baseline,
      ],
      [
        'comparison.toolCount.productionFacade',
        benchmark?.comparison?.toolCount.productionFacade,
      ],
      [
        'comparison.toolsListResultJsonUtf8Bytes.baseline',
        benchmark?.comparison?.toolsListResultJsonUtf8Bytes.baseline,
      ],
      [
        'comparison.toolsListResultJsonUtf8Bytes.productionFacade',
        benchmark?.comparison?.toolsListResultJsonUtf8Bytes.productionFacade,
      ],
      [
        'comparison.inputSchemaUtf8Bytes.baseline',
        benchmark?.comparison?.inputSchemaUtf8Bytes.baseline,
      ],
      [
        'comparison.inputSchemaUtf8Bytes.productionFacade',
        benchmark?.comparison?.inputSchemaUtf8Bytes.productionFacade,
      ],
      [
        'comparison.approximateToolsListTokens.baseline',
        benchmark?.comparison?.approximateToolsListTokens.baseline,
      ],
      [
        'comparison.approximateToolsListTokens.productionFacade',
        benchmark?.comparison?.approximateToolsListTokens.productionFacade,
      ],
      [
        'hyperfocusedSurface.surface.toolCount',
        benchmark?.hyperfocusedSurface?.surface.toolCount,
      ],
      [
        'hyperfocusedSurface.surface.toolsListResultJson.utf8Bytes',
        benchmark?.hyperfocusedSurface?.surface.toolsListResultJson.utf8Bytes,
      ],
      [
        'hyperfocusedSurface.surface.inputSchemas.utf8Bytes',
        benchmark?.hyperfocusedSurface?.surface.inputSchemas.utf8Bytes,
      ],
      [
        'hyperfocusedSurface.surface.toolsListResultJson.approximateTokens.tokens',
        benchmark?.hyperfocusedSurface?.surface.toolsListResultJson
          .approximateTokens.tokens,
      ],
    ];
    const numericValues = new Map<string, number>();
    for (const [path, value] of facadeValues) {
      if (typeof value !== 'number') {
        assert.fail(`benchmark artifact lacks numeric ${path}`);
      }
      numericValues.set(path, value);
    }
    function metric(path: string): string {
      const value = numericValues.get(path);
      if (typeof value !== 'number') {
        assert.fail(`benchmark artifact lacks numeric ${path}`);
      }
      return numberEvidence(value);
    }
    const roundTrips = benchmark?.comparison?.canonicalRoundTrips;
    if (
      typeof roundTrips?.baselineTotal !== 'number' ||
      typeof roundTrips.productionFacadeTotal !== 'number'
    ) {
      assert.fail('benchmark artifact lacks numeric canonical round trips');
    }

    const normalizedPage = page.replaceAll("{' '}", ' ').replace(/\s+/gu, ' ');
    const expectations: Array<[string, string]> = [
      [
        'facade advertised tools',
        `records ${metric('comparison.toolCount.baseline')} → ${metric('comparison.toolCount.productionFacade')} advertised tools`,
      ],
      [
        'facade tools/list bytes',
        `${metric('comparison.toolsListResultJsonUtf8Bytes.baseline')} → ${metric('comparison.toolsListResultJsonUtf8Bytes.productionFacade')} serialized <code>tools/list</code> bytes`,
      ],
      [
        'facade input-schema bytes',
        `${metric('comparison.inputSchemaUtf8Bytes.baseline')} → ${metric('comparison.inputSchemaUtf8Bytes.productionFacade')} input-schema bytes`,
      ],
      [
        'facade heuristic tokens',
        `approximately ${metric('comparison.approximateToolsListTokens.baseline')} → ${metric('comparison.approximateToolsListTokens.productionFacade')} heuristic tokens`,
      ],
      [
        'canonical round trips',
        `${roundTrips.baselineTotal} → ${roundTrips.productionFacadeTotal} minimum scripted round trips`,
      ],
      [
        'hyperfocused advertised tools',
        `surface measures ${metric('hyperfocusedSurface.surface.toolCount')} advertised tool`,
      ],
      [
        'hyperfocused tools/list bytes',
        `${metric('hyperfocusedSurface.surface.toolsListResultJson.utf8Bytes')} serialized <code>tools/list</code> bytes`,
      ],
      [
        'hyperfocused input-schema bytes',
        `${metric('hyperfocusedSurface.surface.inputSchemas.utf8Bytes')} input-schema bytes`,
      ],
      [
        'hyperfocused heuristic tokens',
        `approximately ${metric('hyperfocusedSurface.surface.toolsListResultJson.approximateTokens.tokens')} serialized <code>tools/list</code> heuristic tokens`,
      ],
    ];
    for (const [label, evidence] of expectations) {
      assert.ok(
        normalizedPage.includes(evidence),
        `comparison page lacks ${label}: ${evidence}`,
      );
    }
    assert.ok(page.includes('explicit hyperfocused opt-in surface'));
    assert.equal(page.includes('does not claim either'), false);
  });

  it('has a stable schema, content digest, and publishable markdown', () => {
    assert.equal(matrix.schemaVersion, 'compatibility-matrix/v1');
    assert.match(matrix.contentDigest, /^[0-9a-f]{64}$/u);
    const markdown = renderCompatibilityMarkdown(matrix);
    assert.match(markdown, /No live SAP validation was performed/u);
    assert.match(
      markdown,
      /AFF round-trip evidence is file-format evidence only/u,
    );
    assert.match(markdown, /compatibility-matrix\.json/u);
  });
});
