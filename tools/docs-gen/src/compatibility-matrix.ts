/**
 * Compatibility/evidence matrix generator orchestration.
 *
 * Scanner, surface-default, and rendering logic live in focused modules. This
 * file combines those facts without weakening their evidence boundaries.
 */

import { createHash } from 'node:crypto';
import { scanAdkRegistrations, type AdkScanRow } from './compatibility-adk';
import { sdkLifecycle } from './compatibility-sdk';
import {
  CLI_TYPED_OBJECT_CAPABILITIES,
  LIFECYCLE_OPERATIONS,
  MCP_TYPED_OBJECT_CAPABILITIES,
} from './compatibility-capabilities';
import {
  affEvidence,
  cliBaseLifecycle,
  mcpBaseLifecycle,
  restLifecycle,
  runAffCoverage,
  typedTuiTypes,
  tuiLifecycle,
} from './compatibility-inputs';
import { renderCompatibilityMarkdown } from './compatibility-markdown';
import {
  COMPATIBILITY_MATRIX_SCHEMA_VERSION,
  overlayTypedCapabilities,
  SURFACES,
  type AdkRegistrationFact,
  type AffCoverageReport,
  type AffCoverageRow,
  type CompatibilityMatrix,
  type CompatibilityRow,
} from './compatibility-model';

export type { CompatibilityMatrix } from './compatibility-model';
export { renderCompatibilityMarkdown } from './compatibility-markdown';

function registrationKey(row: AdkScanRow): string {
  return `${row.constructorName}\0${row.endpoint ?? ''}`;
}

function groupAdkRegistrations(
  rows: readonly AdkScanRow[],
): ReadonlyMap<string, readonly AdkScanRow[]> {
  const grouped = new Map<string, AdkScanRow[]>();
  for (const row of rows) {
    grouped.set(row.type, [...(grouped.get(row.type) ?? []), row]);
  }
  return grouped;
}

function registrationFacts(
  registrations: readonly AdkScanRow[],
): readonly AdkRegistrationFact[] {
  return registrations.map((row) => ({
    adtType: row.type,
    kind: row.kind,
    constructor: row.constructorName,
    ...(row.endpoint ? { endpoint: row.endpoint } : {}),
    file: row.file,
    modelClassFound: row.facts.found,
  }));
}

function typedTuiRegistrationKeys(input: {
  readonly registrations: readonly AdkScanRow[];
  readonly typedTypes: ReadonlySet<string>;
}): ReadonlySet<string> {
  return new Set(
    input.registrations
      .filter((row) => input.typedTypes.has(row.type))
      .map(registrationKey),
  );
}

function buildCompatibilityRow(input: {
  readonly objectType: string;
  readonly adkByType: ReadonlyMap<string, readonly AdkScanRow[]>;
  readonly affRows: ReadonlyMap<string, AffCoverageRow>;
  readonly typedTuiObjectTypes: ReadonlySet<string>;
  readonly typedTuiRegistrationKeys: ReadonlySet<string>;
  readonly rest: CompatibilityRow['lifecycle']['rest'];
}): CompatibilityRow {
  const registrations = input.adkByType.get(input.objectType) ?? [];
  const hasTypedTuiRoute =
    input.typedTuiObjectTypes.has(input.objectType) ||
    registrations.some((registration) =>
      input.typedTuiRegistrationKeys.has(registrationKey(registration)),
    );
  const cli = overlayTypedCapabilities({
    support: cliBaseLifecycle(),
    objectType: input.objectType,
    capabilities: CLI_TYPED_OBJECT_CAPABILITIES,
  });
  const mcp = overlayTypedCapabilities({
    support: mcpBaseLifecycle(),
    objectType: input.objectType,
    capabilities: MCP_TYPED_OBJECT_CAPABILITIES,
  });
  const affRow = input.affRows.get(input.objectType);
  return {
    objectType: input.objectType,
    adtTypes: registrations.map((row) => row.type),
    affTypes: affRow ? [input.objectType] : [],
    adk: {
      registered: registrations.length > 0,
      registrations: registrationFacts(registrations),
      boundary:
        'ADK registration and endpoint facts do not by themselves prove full CRUD support.',
    },
    lifecycle: {
      cli,
      mcp,
      sdk: sdkLifecycle(registrations[0]),
      rest: input.rest,
      tui: tuiLifecycle(hasTypedTuiRoute),
    },
    fileFormat: {
      ...(affRow ? { aff: affEvidence(affRow) } : {}),
    },
  };
}

function methodology(): CompatibilityMatrix['methodology'] {
  return {
    supportStates: {
      native:
        'An object-type-specific implementation exists in source for the operation and surface. This is not live runtime proof.',
      'generic-fallback':
        'A type-agnostic operation may address the object after URI/search resolution, but typed UX and object-specific semantics are not guaranteed.',
      'source-backed-only':
        'Source structure suggests capability, but exact operation support is not proven by a dedicated implementation or behavioral evidence.',
      unsupported:
        'No applicable implementation path is exposed within the bounded surface definition.',
      unknown:
        'Available evidence cannot establish support or absence; consumers must not treat the operation as supported.',
    },
    evidenceLevels: {
      none: 'No direct evidence is available.',
      source:
        'Derived from repository source and machine-readable implementation metadata.',
      fixture: 'Derived from checked-in upstream fixture/file-format evidence.',
      mock: 'Derived from mock-server or test-double behavior; no such evidence is asserted in this slice.',
      live: 'Derived from a live SAP system; explicitly absent here.',
    },
    operations: LIFECYCLE_OPERATIONS,
    surfaces: SURFACES,
    rowUniverse:
      'Union of ADK-registered ADT types, official AFF file-format type directories, and object types with typed TUI routes. Surface-specific aliases are mapped only when explicit metadata says so.',
    evidenceBoundary: [
      'No live SAP validation was performed and no live compatibility is claimed.',
      'AFF round-trip evidence is file-format evidence only and never proves ADT lifecycle reachability.',
      'Generic fallback is not native typed UX and may fail for non-source-backed objects.',
      'REST support is limited to the small owned read-only OpenAPI object surface.',
      'SDK means the bounded ADK object-model surface, not every low-level adt-client contract or generic fetch escape hatch.',
      'The write-safety inventory was inspected as methodology input, but its aggregate objectTypes are not used as exact per-surface proof.',
    ],
  };
}

function affInput(
  aff: AffCoverageReport,
  affRows: ReadonlyMap<string, AffCoverageRow>,
): NonNullable<CompatibilityMatrix['inputs']['aff']> {
  return {
    ...(aff.schemaVersion ? { schemaVersion: aff.schemaVersion } : {}),
    ...(aff.generatedBy ? { generatedBy: aff.generatedBy } : {}),
    ...(aff.submodulePin ? { submodulePin: aff.submodulePin } : {}),
    total: aff.total ?? affRows.size,
    covered: aff.covered ?? 0,
  };
}

function digestMatrix(
  matrix: Omit<CompatibilityMatrix, 'contentDigest'>,
): string {
  return createHash('sha256').update(JSON.stringify(matrix)).digest('hex');
}

export function collectCompatibilityMatrix(root: string): CompatibilityMatrix {
  const aff = runAffCoverage(root);
  const affRows = new Map(
    (aff.rows ?? []).map((row) => [row.type.toUpperCase(), row] as const),
  );
  const adkRows = scanAdkRegistrations(root);
  const adkByType = groupAdkRegistrations(adkRows);
  const typedTuiObjectTypes = typedTuiTypes(root);
  const typedTuiKeys = typedTuiRegistrationKeys({
    registrations: adkRows,
    typedTypes: typedTuiObjectTypes,
  });
  const rest = restLifecycle(root);
  const universe = new Set<string>([
    ...affRows.keys(),
    ...adkByType.keys(),
    ...typedTuiObjectTypes,
  ]);
  const rows = [...universe]
    .sort((a, b) => a.localeCompare(b))
    .map((objectType) =>
      buildCompatibilityRow({
        objectType,
        adkByType,
        affRows,
        typedTuiObjectTypes,
        typedTuiRegistrationKeys: typedTuiKeys,
        rest,
      }),
    );
  const withoutDigest = {
    schemaVersion: COMPATIBILITY_MATRIX_SCHEMA_VERSION,
    generatedBy: 'tools/docs-gen/src/compatibility-matrix.ts',
    methodology: methodology(),
    liveEvidence: {
      status: 'absent-not-validated' as const,
      statement:
        'No row in this matrix was validated against a live SAP system in this generation pipeline.',
    },
    inputs: { aff: affInput(aff, affRows) },
    rows,
  } satisfies Omit<CompatibilityMatrix, 'contentDigest'>;
  return { ...withoutDigest, contentDigest: digestMatrix(withoutDigest) };
}

export function generateCompatibilityArtifacts(root: string): {
  matrix: CompatibilityMatrix;
  json: string;
  markdown: string;
} {
  const matrix = collectCompatibilityMatrix(root);
  return {
    matrix,
    json: `${JSON.stringify(matrix, null, 2)}\n`,
    markdown: renderCompatibilityMarkdown(matrix),
  };
}
