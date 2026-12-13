/**
 * Human-readable rendering for the generated compatibility matrix.
 */

import { LIFECYCLE_OPERATIONS } from './compatibility-capabilities';
import type {
  CompatibilityMatrix,
  CompatibilityRow,
  LifecycleSupport,
  SupportState,
} from './compatibility-model';
import { SURFACES } from './compatibility-model';
import { frontmatter, generatedNote, table } from './markdown';
import { code } from './inline-code';
import { escapeCell } from './escape';

function glyph(state: SupportState): string {
  switch (state) {
    case 'native':
      return '●';
    case 'generic-fallback':
      return '◐';
    case 'source-backed-only':
      return '○';
    case 'unsupported':
      return '—';
    case 'unknown':
      return '?';
  }
}

function supportCompact(support: LifecycleSupport): string {
  return LIFECYCLE_OPERATIONS.map((operation) =>
    glyph(support[operation].state),
  ).join('');
}

function countNative(rows: readonly CompatibilityRow[]): number {
  return rows.reduce(
    (count, row) =>
      count +
      SURFACES.reduce(
        (surfaceCount, surface) =>
          surfaceCount +
          LIFECYCLE_OPERATIONS.filter(
            (operation) => row.lifecycle[surface][operation].state === 'native',
          ).length,
        0,
      ),
    0,
  );
}

function legendRows(): string[][] {
  return [
    [
      '●',
      'native',
      'Object-type-specific implementation evidence exists in source. Still not live runtime proof.',
    ],
    [
      '◐',
      'generic-fallback',
      'Type-agnostic operation may address the object; no typed object semantics or UX are implied.',
    ],
    [
      '○',
      'source-backed-only',
      'Source structure suggests capability, but exact operation support is unproven.',
    ],
    [
      '—',
      'unsupported',
      'No applicable implementation path is exposed in the bounded surface.',
    ],
    ['?', 'unknown', 'Evidence cannot establish support or absence.'],
  ].map((row) => row.map(escapeCell));
}

function objectRows(matrix: CompatibilityMatrix): string[][] {
  return matrix.rows.map((row) => [
    code(row.objectType),
    escapeCell(row.fileFormat.aff?.support ?? '—'),
    supportCompact(row.lifecycle.cli),
    supportCompact(row.lifecycle.mcp),
    supportCompact(row.lifecycle.sdk),
    supportCompact(row.lifecycle.rest),
    supportCompact(row.lifecycle.tui),
  ]);
}

function summaryRows(matrix: CompatibilityMatrix): string[][] {
  const verifiedAff = matrix.rows.filter(
    (row) => (row.fileFormat.aff?.roundtrip?.passed ?? 0) > 0,
  ).length;
  const registered = matrix.rows.filter((row) => row.adk.registered).length;
  return [
    ['Rows in union universe', String(matrix.rows.length)],
    ['Rows with ADK registration', String(registered)],
    ['Rows with passing AFF fixture examples', String(verifiedAff)],
    [
      'AFF covered types reported by input',
      `${matrix.inputs.aff?.covered ?? 0}/${matrix.inputs.aff?.total ?? 0}`,
    ],
    ['Native operation/surface cells', String(countNative(matrix.rows))],
    ['Live SAP evidence', 'Absent — not validated'],
  ].map((row) => row.map(escapeCell));
}

function methodologyLines(): string[] {
  return [
    '- **Row universe:** union of ADK-registered object types, official AFF types, and object types with typed TUI routes. AFF rows are included even when ADT CRUD is absent because file-format compatibility is independently useful evidence; typed-TUI-only rows are included so native read-only UX coverage cannot disappear from the matrix.',
    '- **ADT evidence stays separate from AFF evidence:** AFF round-trips measure schema/file serialization behavior against upstream fixtures. They do not prove that ADT can create, read, write, delete, or activate the object.',
    '- **CLI/MCP native support:** comes only from explicit typed command/tool metadata backed by implementation files. Generic `get`, `source`, `update_source`, URI delete, and activation tools are marked `generic-fallback` at most.',
    '- **SDK/ADK:** registration and endpoint facts are exposed, but registration alone is not full CRUD proof. Writable inherited model paths are conservatively marked `source-backed-only` unless a concrete typed operation is visible.',
    '- **REST:** the owned OpenAPI surface currently exposes read-only object metadata/source operations. There are no REST object create/write/delete/activate operations in this slice.',
    '- **TUI:** typed routes are distinguished from the read-only generic object fallback page. TUI does not expose lifecycle writes.',
    '- **Write-safety inventory:** inspected as a boundary input, but aggregate `objectTypes` are not treated as exact per-surface proof because those lists can union multiple bindings.',
    '- **No live validation:** absence of live evidence is deliberate. Treat every cell as repository evidence, not as a guarantee against a particular SAP release or configuration.',
  ];
}

export function renderCompatibilityMarkdown(
  matrix: CompatibilityMatrix,
): string {
  return [
    frontmatter({
      title: 'Compatibility evidence matrix',
      description:
        'Generated object compatibility and evidence matrix with explicit support boundaries.',
    }),
    '',
    generatedNote(
      'ADK registrations, typed CLI/MCP capabilities, REST OpenAPI, TUI pages, and AFF coverage evidence',
    ),
    '',
    '# Compatibility evidence matrix',
    '',
    'This page is generated evidence, not a hand-maintained support promise. It shows what the repository can prove from source, fixtures, and machine-readable implementation metadata. It does **not** claim live SAP validation.',
    '',
    ':::warning Evidence boundary',
    'No live SAP validation was performed. Source-backed support is not runtime-verified support. Mock or fixture evidence is not live SAP evidence. Generic fallback is not typed UX. AFF round-trip evidence is file-format evidence only and never proves ADT create/read/write/delete/activate reachability.',
    ':::',
    '',
    `Download the machine-readable artifact: [compatibility-matrix.json](/compatibility-matrix.json). Content digest: \`${matrix.contentDigest}\`.`,
    '',
    '## Legend',
    '',
    'Each surface cell uses five symbols in lifecycle order **read / write / create / delete / activate**:',
    '',
    table(['Symbol', 'State', 'Meaning'], legendRows()),
    '',
    'Evidence levels are `none`, `source`, `fixture`, `mock`, and `live`. `live` is explicitly absent in this artifact. AFF support shown in the AFF column is separate file-format evidence.',
    '',
    '## Summary',
    '',
    table(['Fact', 'Value'], summaryRows(matrix)),
    '',
    '## Object matrix',
    '',
    table(
      ['Object', 'AFF file-format', 'CLI', 'MCP', 'SDK/ADK', 'REST', 'TUI'],
      objectRows(matrix),
    ),
    '',
    '## Methodology and limitations',
    '',
    ...methodologyLines(),
    '',
  ].join('\n');
}
