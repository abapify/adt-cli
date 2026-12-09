/**
 * Deterministic MCP ergonomics benchmark runner.
 *
 * The runner inspects the real `createMcpServer()` registration surface over
 * in-memory MCP transport. It never invokes a tool handler and never creates
 * an ADT client.
 */

import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../lib/server';
import type { McpToolSurface } from '../lib/tool-surface';
import {
  CANONICAL_AGENT_TASKS,
  type CanonicalAgentTask,
} from './canonical-tasks';
import {
  PROJECTED_FACADE_ADMIN_ALIAS_NOTE,
  PROJECTED_FACADE_TOOLS,
  projectedFacadeToolActions,
  type ProjectedFacadeTool,
} from './facade-projection';

export interface SerializedSize {
  utf8Bytes: number;
  characters: number;
}

export interface ApproximateTokenEstimate {
  heuristic: 'ceil(unicode_characters / 4)';
  tokens: number;
  label: 'approximate_heuristic_not_exact';
}

export interface ToolSurfaceMeasurement {
  name: string;
  descriptionCharacters: number;
  inputSchema: SerializedSize & {
    approximateTokens: ApproximateTokenEstimate;
  };
}

export interface SurfaceMeasurement {
  toolCount: number;
  toolNames: readonly string[];
  toolsListResultJson: SerializedSize & {
    approximateTokens: ApproximateTokenEstimate;
    serialization: string;
    sha256: string;
  };
  inputSchemas: SerializedSize & {
    approximateTokens: ApproximateTokenEstimate;
    aggregation: string;
  };
  tools: readonly ToolSurfaceMeasurement[];
}

export interface CanonicalTaskBenchmark {
  id: string;
  title: string;
  category: CanonicalAgentTask['category'];
  goal: string;
  baselineAssumptions: readonly string[];
  currentSequence: CanonicalAgentTask['currentSequence'];
  currentRoundTrips: number;
  currentCoverage: {
    covered: boolean;
    missingTools: readonly string[];
  };
  projectedSequence: CanonicalAgentTask['projectedSequence'];
  projectedRoundTrips: number;
  roundTripDelta: number;
  projectionRationale: string;
}

export interface SurfaceComparison {
  toolCount: {
    current: number;
    projected: number;
    reduction: number;
    reductionPercent: number;
  };
  toolsListResultJsonUtf8Bytes: {
    current: number;
    projected: number;
    reduction: number;
    reductionPercent: number;
  };
  inputSchemaUtf8Bytes: {
    current: number;
    projected: number;
    reduction: number;
    reductionPercent: number;
  };
  approximateToolsListTokens: {
    current: number;
    projected: number;
    reduction: number;
    reductionPercent: number;
    heuristic: string;
  };
  canonicalRoundTrips: {
    currentTotal: number;
    projectedTotal: number;
    reduction: number;
    reductionPercent: number;
    currentAveragePerTask: number;
    projectedAveragePerTask: number;
  };
}

export interface McpErgonomicsBenchmarkArtifact {
  schemaVersion: 'mcp-ergonomics-benchmark/v3';
  artifactKind: 'offline-mcp-surface-benchmark';
  deterministic: true;
  generatedBy: {
    updateCommand: 'bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache';
    checkCommand: 'bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache';
    source: 'packages/adt-mcp/src/benchmark/run.ts';
  };
  evidenceBoundaries: {
    noLiveSapValidation: string;
    scriptedRoundTrips: string;
    toolSelectionErrorRate: string;
    serializedJson: string;
    implementedFacade: string;
    projection: string;
  };
  methodology: {
    surfaceMeasurement: string;
    roundTripBaseline: string;
    tokenEstimate: string;
    facadeProjection: string;
  };
  currentSurface: SurfaceMeasurement;
  implementedPartialFacade: {
    status: 'implemented_partial_experimental';
    toolSurface: 'facade';
    implementedTools: readonly [
      'sap_admin',
      'sap_read',
      'sap_search',
      'sap_navigate',
      'sap_quality',
      'sap_activate',
      'sap_write',
      'sap_transport',
    ];
    boundary: string;
    surface: SurfaceMeasurement;
  };
  canonicalTasks: {
    taskCount: number;
    coveredTaskCount: number;
    coveragePercent: number;
    tasks: readonly CanonicalTaskBenchmark[];
  };
  projectedFacade: {
    status: 'projection_only_as_complete_facade';
    adminToolAliasNote: string;
    surface: SurfaceMeasurement;
    tools: readonly ProjectedFacadeTool[];
  };
  comparison: SurfaceComparison;
}

const TOKEN_HEURISTIC = 'ceil(unicode_characters / 4)';

function unicodeCharacters(value: string): number {
  return Array.from(value).length;
}

function serializedSize(value: unknown): SerializedSize & {
  json: string;
  approximateTokens: ApproximateTokenEstimate;
} {
  const json = JSON.stringify(value);
  const characters = unicodeCharacters(json);
  return {
    json,
    utf8Bytes: Buffer.byteLength(json, 'utf8'),
    characters,
    approximateTokens: {
      heuristic: TOKEN_HEURISTIC,
      tokens: Math.ceil(characters / 4),
      label: 'approximate_heuristic_not_exact',
    },
  };
}

function publicSize(
  measured: SerializedSize & { approximateTokens: ApproximateTokenEstimate },
): SerializedSize & { approximateTokens: ApproximateTokenEstimate } {
  return {
    utf8Bytes: measured.utf8Bytes,
    characters: measured.characters,
    approximateTokens: measured.approximateTokens,
  };
}

export interface MeasurableToolListResult {
  tools: readonly {
    name: string;
    description?: string;
    inputSchema: unknown;
  }[];
}

export function measureToolList(
  result: MeasurableToolListResult,
): SurfaceMeasurement {
  const toolsListResultJson = serializedSize(result);
  const schemaMeasurements = result.tools.map((tool) => {
    const inputSchema = serializedSize(tool.inputSchema);
    return {
      name: tool.name,
      descriptionCharacters: unicodeCharacters(tool.description ?? ''),
      inputSchema: publicSize(inputSchema),
    };
  });
  const aggregateSchemaCharacters = schemaMeasurements.reduce(
    (sum, tool) => sum + tool.inputSchema.characters,
    0,
  );
  const aggregateSchemaBytes = schemaMeasurements.reduce(
    (sum, tool) => sum + tool.inputSchema.utf8Bytes,
    0,
  );

  return {
    toolCount: result.tools.length,
    toolNames: result.tools.map((tool) => tool.name),
    toolsListResultJson: {
      ...publicSize(toolsListResultJson),
      sha256: createHash('sha256')
        .update(toolsListResultJson.json, 'utf8')
        .digest('hex'),
      serialization:
        'Compact JSON.stringify serialization of the ListToolsResult object returned by the MCP SDK client; no whitespace.',
    },
    inputSchemas: {
      utf8Bytes: aggregateSchemaBytes,
      characters: aggregateSchemaCharacters,
      approximateTokens: {
        heuristic: TOKEN_HEURISTIC,
        tokens: Math.ceil(aggregateSchemaCharacters / 4),
        label: 'approximate_heuristic_not_exact',
      },
      aggregation:
        'Sum of compact per-tool inputSchema serializations; concatenation delimiters are not included.',
    },
    tools: schemaMeasurements,
  };
}

async function measureRegisteredMcpSurface(
  toolSurface: McpToolSurface,
): Promise<SurfaceMeasurement> {
  const server = createMcpServer({
    toolSurface,
    // The benchmark must never resolve credentials or create an ADT client.
    clientFactory: () => {
      throw new Error(
        'Benchmark surface inspection is offline; tool execution is not allowed',
      );
    },
    // Explicit empty policy avoids dependence on operator environment variables.
    writeSafetyPolicy: {},
  });
  const client = new Client({ name: 'mcp-ergonomics-benchmark', version: '1' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const result = await client.listTools();
    return measureToolList(result);
  } finally {
    await client.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

export async function measureCurrentMcpSurface(): Promise<SurfaceMeasurement> {
  // `full` is the production default. Passing it explicitly isolates this
  // deterministic benchmark from a developer machine's MCP_TOOL_SURFACE.
  return await measureRegisteredMcpSurface('full');
}

export async function measureImplementedFacadeSurface(): Promise<SurfaceMeasurement> {
  return await measureRegisteredMcpSurface('facade');
}

function measureProjectedFacadeSurface(): SurfaceMeasurement {
  const result = {
    tools: PROJECTED_FACADE_TOOLS,
  };
  return measureToolList(result);
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function reduction(current: number, projected: number) {
  return {
    current,
    projected,
    reduction: current - projected,
    reductionPercent:
      current === 0 ? 0 : round2(((current - projected) / current) * 100),
  };
}

function benchmarkCanonicalTasks(
  currentToolNames: readonly string[],
): readonly CanonicalTaskBenchmark[] {
  const available = new Set(currentToolNames);
  return CANONICAL_AGENT_TASKS.map((task) => {
    const missingTools = [
      ...new Set(
        task.currentSequence
          .map((step) => step.tool)
          .filter((tool) => !available.has(tool)),
      ),
    ];
    return {
      id: task.id,
      title: task.title,
      category: task.category,
      goal: task.goal,
      baselineAssumptions: task.baselineAssumptions,
      currentSequence: task.currentSequence,
      currentRoundTrips: task.currentSequence.length,
      currentCoverage: {
        covered: missingTools.length === 0,
        missingTools,
      },
      projectedSequence: task.projectedSequence,
      projectedRoundTrips: task.projectedSequence.length,
      roundTripDelta:
        task.currentSequence.length - task.projectedSequence.length,
      projectionRationale: task.projectionRationale,
    };
  });
}

function compareSurfaces(
  current: SurfaceMeasurement,
  projected: SurfaceMeasurement,
  tasks: readonly CanonicalTaskBenchmark[],
): SurfaceComparison {
  const currentRoundTrips = tasks.reduce(
    (sum, task) => sum + task.currentRoundTrips,
    0,
  );
  const projectedRoundTrips = tasks.reduce(
    (sum, task) => sum + task.projectedRoundTrips,
    0,
  );
  const roundTrips = reduction(currentRoundTrips, projectedRoundTrips);

  return {
    toolCount: reduction(current.toolCount, projected.toolCount),
    toolsListResultJsonUtf8Bytes: reduction(
      current.toolsListResultJson.utf8Bytes,
      projected.toolsListResultJson.utf8Bytes,
    ),
    inputSchemaUtf8Bytes: reduction(
      current.inputSchemas.utf8Bytes,
      projected.inputSchemas.utf8Bytes,
    ),
    approximateToolsListTokens: {
      ...reduction(
        current.toolsListResultJson.approximateTokens.tokens,
        projected.toolsListResultJson.approximateTokens.tokens,
      ),
      heuristic: `Approximate only: ${TOKEN_HEURISTIC}; tokenization is model-specific.`,
    },
    canonicalRoundTrips: {
      currentTotal: roundTrips.current,
      projectedTotal: roundTrips.projected,
      reduction: roundTrips.reduction,
      reductionPercent: roundTrips.reductionPercent,
      currentAveragePerTask:
        tasks.length === 0 ? 0 : round2(currentRoundTrips / tasks.length),
      projectedAveragePerTask:
        tasks.length === 0 ? 0 : round2(projectedRoundTrips / tasks.length),
    },
  };
}

const IMPLEMENTED_FACADE_TOOLS = [
  'sap_admin',
  'sap_read',
  'sap_search',
  'sap_navigate',
  'sap_quality',
  'sap_activate',
  'sap_write',
  'sap_transport',
] as const;

function benchmarkEvidenceBoundaries(): McpErgonomicsBenchmarkArtifact['evidenceBoundaries'] {
  return {
    noLiveSapValidation:
      'No live SAP system was contacted or validated. Surface measurement uses the real MCP registration path over in-memory transport; cited integration tests use in-process mocks/fixtures only.',
    scriptedRoundTrips:
      'Round trips are minimum MCP tools/call invocations in curated correct scripted sequences. They exclude MCP initialize, tools/list, HTTP sap_connect/sap_disconnect session lifecycle, retries, exploration, and remediation loops.',
    toolSelectionErrorRate:
      'Tool-selection error rate is not measured. Static schema metrics cannot infer how often a real LLM chooses the wrong tool, and this benchmark deliberately does not invent such a metric.',
    serializedJson:
      'Exact byte/character measurements are for deterministic compact JSON.stringify serializations of SDK result objects. In-memory MCP transport does not expose raw wire bytes; no network wire capture is claimed.',
    implementedFacade:
      'sap_admin, sap_read, sap_search, sap_navigate, sap_quality, sap_activate, sap_write, and sap_transport are implemented production tools only when the server is explicitly configured with toolSurface=facade or toolSurface=both. The measured facade surface is partial and experimental; sap_admin implements exact MCP transport-control connect/disconnect session lifecycle aliases plus the read-only system_info/discovery slice and the four typed read-only FLP actions flp_list_catalogs, flp_list_groups, flp_list_tiles, and flp_get_tile plus the two typed read-only STRUST actions certificates_list_pses and certificates_list and the two typed write-gated STRUST mutation actions certificates_upload and certificates_delete plus the typed external-side-effects-gated RFC invocation action rfc plus the six typed read-only gCTS actions gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, and gcts_config_list plus the two typed write-gated gCTS config mutation actions gcts_config_set and gcts_config_unset plus the three typed transport-mutation-gated gCTS branch mutation actions gcts_create_branch, gcts_checkout_branch, and gcts_switch_branch plus the three typed transport-mutation-gated gCTS repository mutation actions gcts_create_repo, gcts_clone_repo, and gcts_pull plus the destructive-delete-gated gcts_delete_repo and gcts_delete_branch actions and the external-side-effects-gated gcts_commit and gcts_push actions, sap_quality implements syntax_check, local-only lint, local-only lint_and_fix, local-only list_rules, safe-execute unit_tests, and safe-execute atc_run, sap_activate implements only the mutating write-gated object/objects/package activation slice, sap_write implements only the mutating write-gated create_object_with_source composite slice plus the update_source/edit_method source-write slice, the destructive-delete-gated delete_object slice, the write-gated clone_object slice, and the write-gated checkin_dry_run/checkin_apply local-checkin slice, sap_transport implements the read-only inspect_current/list/inspect/objects/metadata transport-inspection slice plus write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete, and the surface does not include coarse gCTS dispatch, generic operation dispatch, or broader transport management.',
    projection:
      'The full multi-tool intent facade remains benchmark projection data only as a complete end-state surface. sap_admin is implemented as the partial connect/disconnect/system_info/discovery plus typed FLP-read, STRUST-read, and typed STRUST certificate-mutation slice plus the typed RFC invocation slice plus the six typed read-only gCTS actions plus the two typed write-gated gCTS config mutation actions plus the three typed transport-mutation-gated gCTS branch mutation actions plus the six typed repository mutation actions gcts_create_repo/gcts_clone_repo/gcts_delete_repo/gcts_pull/gcts_commit/gcts_push and the destructive-delete-gated branch mutation action gcts_delete_branch; connect and disconnect are MCP transport-control lifecycle aliases rather than CLI or repository operations, while coarse gcts remains projection-only and unlisted mutating gCTS operations fail closed, coarse certificates dispatch is deliberately absent from the typed projection, and generic operation dispatch remains projection-only. The implemented rfc action is an exact typed alias over fine-grained call_rfc behavior and does not imply generic ancillary-service dispatch. The exact canonical CLI adt rfc and gCTS commands already exist; this slice creates no CLI command. gcts_config_get, gcts_config_list, gcts_config_set, and gcts_config_unset are exact typed aliases over fine-grained gcts_config get/list/set/unset behavior; gcts_create_branch, gcts_checkout_branch, and gcts_switch_branch are exact typed aliases over the fine-grained branch mutation tools through shared operations; gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, and gcts_push are exact typed aliases over the fine-grained repository mutation tools through shared operations; gcts_delete_branch is an exact typed alias over the fine-grained branch-delete tool through the shared operation; and CLI-to-facade parity is transitive mock evidence through fine-grained equality rather than live validation; the CLI has no direct repo get command, so config list is the nearest CLI repository-metadata evidence. sap_quality, sap_activate, sap_write, and sap_transport appear in the projection as target end-state modeling even though partial slices are implemented; quality lint_and_fix and list_rules are implemented local lint helper actions, while clone_object is implemented in the partial facade without activation or rollback (create_object_with_source is implemented without activation or rollback, and destructive delete_object is implemented without confirmation, activation, or rollback semantics), activation/source writing remain mutating write-gated slices rather than default behavior, and write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete are implemented while other transport-management actions remain projection-only. Projection byte counts are exact only for the projection descriptors in this artifact.',
  };
}

function benchmarkMethodology(): McpErgonomicsBenchmarkArtifact['methodology'] {
  return {
    surfaceMeasurement:
      'createMcpServer() is connected to an MCP SDK Client using InMemoryTransport for both the default full surface and the explicit facade surface; clientFactory throws if any handler attempts to acquire an ADT client. The benchmark calls listTools() only.',
    roundTripBaseline:
      'One round trip means one scripted MCP tools/call after initialization. Inputs are assumed correct, object resolution succeeds without retries, and no optional exploratory calls are included.',
    tokenEstimate: `Approximate token estimate uses ${TOKEN_HEURISTIC}. It is a coarse heuristic, not a tokenizer result and not exact for any model.`,
    facadeProjection: `${PROJECTED_FACADE_ADMIN_ALIAS_NOTE} Projected sequences encode explicit composite-intent assumptions task by task.`,
  };
}

function implementedPartialFacadeMeasurement(
  surface: SurfaceMeasurement,
): McpErgonomicsBenchmarkArtifact['implementedPartialFacade'] {
  return {
    status: 'implemented_partial_experimental',
    toolSurface: 'facade',
    implementedTools: IMPLEMENTED_FACADE_TOOLS,
    boundary:
      'Measured through the real registration path in facade mode. This is not the full projected facade: sap_admin implements connect/disconnect/session lifecycle control plus read-only system_info/discovery, typed flp_list_catalogs/flp_list_groups/flp_list_tiles/flp_get_tile and certificates_list_pses/certificates_list reads, and write/destructive-delete-gated certificates_upload/certificates_delete mutations, and external-side-effects-gated rfc invocation plus typed read-only gcts_list_repos/gcts_get_repo/gcts_list_branches/gcts_log/gcts_config_get/gcts_config_list actions and typed write-gated gcts_config_set/gcts_config_unset mutations and typed transport-mutation-gated gcts_create_branch/gcts_checkout_branch/gcts_switch_branch mutations and typed transport-mutation-gated gcts_create_repo/gcts_clone_repo/gcts_pull repository mutations plus destructive-delete-gated gcts_delete_repo/gcts_delete_branch and external-side-effects-gated gcts_commit/gcts_push, while coarse gcts remains projection-only and unlisted mutating gCTS operations fail closed, coarse certificates dispatch is deliberately absent from the typed projection, and generic operation dispatch remains projection-only; transport implements the read-only inspect_current/list/inspect/objects/metadata inspection slice plus write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete, while other task-management actions remain projection-only; write implements only the create_object_with_source composite plus update_source/edit_method, write-gated destructive delete_object, write-gated clone_object, and checkin_dry_run/checkin_apply; quality implements syntax_check, local-only lint, local-only lint_and_fix, local-only list_rules, safe-execute unit_tests, and safe-execute atc_run. Activation implements only object/objects/package, mutates SAP repository state, and requires explicit write and activation policy enablement. Source writing mutates SAP repository state, uses SAP locks/transports, and requires explicit write policy enablement. Navigation is partial and read-only.',
    surface,
  };
}

function canonicalTaskSummary(
  tasks: readonly CanonicalTaskBenchmark[],
): McpErgonomicsBenchmarkArtifact['canonicalTasks'] {
  const coveredTaskCount = tasks.filter(
    (task) => task.currentCoverage.covered,
  ).length;
  return {
    taskCount: tasks.length,
    coveredTaskCount,
    coveragePercent: round2((coveredTaskCount / tasks.length) * 100),
    tasks,
  };
}

export function buildArtifact(
  currentSurface: SurfaceMeasurement,
  implementedFacadeSurface: SurfaceMeasurement,
): McpErgonomicsBenchmarkArtifact {
  const projectedSurface = measureProjectedFacadeSurface();
  const tasks = benchmarkCanonicalTasks(currentSurface.toolNames);

  return {
    schemaVersion: 'mcp-ergonomics-benchmark/v3',
    artifactKind: 'offline-mcp-surface-benchmark',
    deterministic: true,
    generatedBy: {
      updateCommand:
        'bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache',
      checkCommand: 'bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache',
      source: 'packages/adt-mcp/src/benchmark/run.ts',
    },
    evidenceBoundaries: benchmarkEvidenceBoundaries(),
    methodology: benchmarkMethodology(),
    currentSurface,
    implementedPartialFacade: implementedPartialFacadeMeasurement(
      implementedFacadeSurface,
    ),
    canonicalTasks: canonicalTaskSummary(tasks),
    projectedFacade: {
      status: 'projection_only_as_complete_facade',
      adminToolAliasNote: PROJECTED_FACADE_ADMIN_ALIAS_NOTE,
      surface: projectedSurface,
      tools: PROJECTED_FACADE_TOOLS,
    },
    comparison: compareSurfaces(currentSurface, projectedSurface, tasks),
  };
}

export async function generateBenchmarkArtifact(): Promise<McpErgonomicsBenchmarkArtifact> {
  const currentSurface = await measureCurrentMcpSurface();
  const implementedFacadeSurface = await measureImplementedFacadeSurface();
  return buildArtifact(currentSurface, implementedFacadeSurface);
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US', {
    useGrouping: true,
    maximumFractionDigits: 2,
  });
}

function escapeMarkdownCell(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll('\n', '<br>');
}

function sequenceMarkdown(
  sequence: readonly { tool: string; purpose?: string; action?: string }[],
): string {
  return sequence
    .map((step) => (step.action ? `${step.tool}(${step.action})` : step.tool))
    .join('<br>');
}

function comparisonRow(
  label: string,
  current: number,
  projected: number,
  reductionPercent: number,
): string {
  return `| ${label} | ${formatNumber(current)} | ${formatNumber(projected)} | ${formatNumber(current - projected)} | ${formatNumber(reductionPercent)}% |`;
}

function headlineComparisonRows(
  comparison: McpErgonomicsBenchmarkArtifact['comparison'],
): string[] {
  return [
    comparisonRow(
      'Advertised tools',
      comparison.toolCount.current,
      comparison.toolCount.projected,
      comparison.toolCount.reductionPercent,
    ),
    comparisonRow(
      'Compact tools/list result UTF-8 bytes',
      comparison.toolsListResultJsonUtf8Bytes.current,
      comparison.toolsListResultJsonUtf8Bytes.projected,
      comparison.toolsListResultJsonUtf8Bytes.reductionPercent,
    ),
    comparisonRow(
      'Input-schema UTF-8 bytes',
      comparison.inputSchemaUtf8Bytes.current,
      comparison.inputSchemaUtf8Bytes.projected,
      comparison.inputSchemaUtf8Bytes.reductionPercent,
    ),
    comparisonRow(
      'Approximate tools/list tokens (heuristic)',
      comparison.approximateToolsListTokens.current,
      comparison.approximateToolsListTokens.projected,
      comparison.approximateToolsListTokens.reductionPercent,
    ),
    comparisonRow(
      'Canonical scripted round trips (sum)',
      comparison.canonicalRoundTrips.currentTotal,
      comparison.canonicalRoundTrips.projectedTotal,
      comparison.canonicalRoundTrips.reductionPercent,
    ),
  ];
}

function renderIntroAndHeadlineLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  const current = artifact.currentSurface;
  return [
    '---',
    'title: MCP ergonomics benchmark',
    'description: Deterministic offline comparison of the default fine-grained MCP tool surface, the implemented partial facade, and a projection of the complete intent-based facade.',
    '---',
    '',
    '# MCP ergonomics benchmark',
    '',
    '> **Evidence boundaries — read before using these numbers.**',
    `> - ${artifact.evidenceBoundaries.noLiveSapValidation}`,
    `> - ${artifact.evidenceBoundaries.scriptedRoundTrips}`,
    `> - ${artifact.evidenceBoundaries.toolSelectionErrorRate}`,
    `> - ${artifact.evidenceBoundaries.implementedFacade}`,
    `> - ${artifact.evidenceBoundaries.projection}`,
    '',
    'This report is generated deterministically. Do not edit it by hand; regenerate it with:',
    '',
    '```bash',
    artifact.generatedBy.updateCommand,
    '```',
    '',
    'Validate freshness with:',
    '',
    '```bash',
    artifact.generatedBy.checkCommand,
    '```',
    '',
    '## Headline measurements',
    '',
    '| Metric | Current fine-grained surface | Projected facade | Reduction | Reduction % |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...headlineComparisonRows(artifact.comparison),
    '',
    `The current surface advertises **${current.toolCount} tools**. Its compact serialized \`tools/list\` result is **${formatNumber(current.toolsListResultJson.utf8Bytes)} UTF-8 bytes** / **${formatNumber(current.toolsListResultJson.characters)} Unicode characters**; per-tool input schemas sum to **${formatNumber(current.inputSchemas.utf8Bytes)} UTF-8 bytes** / **${formatNumber(current.inputSchemas.characters)} Unicode characters**.`,
    '',
    `Current compact \`tools/list\` SHA-256 digest: \`${current.toolsListResultJson.sha256}\`. This fingerprint detects equal-length schema or description mutations that byte counts alone cannot distinguish.`,
    '',
    `The token row uses the explicit heuristic \`${TOKEN_HEURISTIC}\` and is **approximate, not exact**. Exact bytes and characters are the reproducible measurements.`,
    '',
  ];
}

function renderCanonicalTaskLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  return [
    '## Canonical scripted tasks',
    '',
    `Canonical coverage: **${artifact.canonicalTasks.coveredTaskCount}/${artifact.canonicalTasks.taskCount} tasks fully covered** by tools advertised in the current surface (${formatNumber(artifact.canonicalTasks.coveragePercent)}%).`,
    '',
    '| Task | Current sequence | Current round trips | Projected facade sequence | Projected round trips | Projection note |',
    '| --- | --- | ---: | --- | ---: | --- |',
    ...artifact.canonicalTasks.tasks.map(
      (task) =>
        `| **${escapeMarkdownCell(task.title)}**<br>\`${task.id}\` | ${escapeMarkdownCell(sequenceMarkdown(task.currentSequence))} | ${task.currentRoundTrips} | ${escapeMarkdownCell(sequenceMarkdown(task.projectedSequence))} | ${task.projectedRoundTrips} | ${escapeMarkdownCell(task.projectionRationale)} |`,
    ),
    '',
    '### Task detail and evidence',
    '',
    ...artifact.canonicalTasks.tasks.flatMap((task) => [
      `#### ${task.title}`,
      '',
      `- **Goal:** ${task.goal}`,
      `- **Baseline assumptions:** ${task.baselineAssumptions.join(' ')}`,
      `- **Current coverage:** ${task.currentCoverage.covered ? 'covered' : `missing ${task.currentCoverage.missingTools.join(', ')}`}`,
      '- **Current sequence evidence:**',
      ...task.currentSequence.flatMap((step) => [
        `  - \`${step.tool}\` — ${step.purpose}`,
        ...step.evidence.map(
          (evidence) =>
            `    - ${evidence.kind}: \`${evidence.path}\` — ${evidence.note}`,
        ),
      ]),
      '',
    ]),
  ];
}

function renderProjectionAndLargestSchemaLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  const projected = artifact.projectedFacade.surface;
  const largestTools = [...artifact.currentSurface.tools]
    .sort((a, b) => b.inputSchema.utf8Bytes - a.inputSchema.utf8Bytes)
    .slice(0, 10);
  const implemented = artifact.implementedPartialFacade.surface;
  const implementedToolNames = implemented.toolNames
    .map((name) => `\`${name}\``)
    .join(', ');
  return [
    '## Implemented partial facade',
    '',
    `Status: \`${artifact.implementedPartialFacade.status}\`. ${artifact.implementedPartialFacade.boundary}`,
    '',
    `The explicit \`facade\` surface advertises **${implemented.toolCount} tools**: ${implementedToolNames}. Its compact serialized \`tools/list\` result is **${formatNumber(implemented.toolsListResultJson.utf8Bytes)} UTF-8 bytes** / **${formatNumber(implemented.toolsListResultJson.characters)} Unicode characters**; per-tool input schemas sum to **${formatNumber(implemented.inputSchemas.utf8Bytes)} UTF-8 bytes** / **${formatNumber(implemented.inputSchemas.characters)} Unicode characters**.`,
    '',
    '| Implemented facade tool | Input-schema UTF-8 bytes | Input-schema characters |',
    '| --- | ---: | ---: |',
    ...implemented.tools.map(
      (tool) =>
        `| \`${tool.name}\` | ${formatNumber(tool.inputSchema.utf8Bytes)} | ${formatNumber(tool.inputSchema.characters)} |`,
    ),
    '',
    'This measurement is real production registration evidence for the implemented read/search/navigation/quality/activation/source-write/transport slice only. Transport inspection is partial and create_task/create_request_with_task/release/reassign/update are write-gated mutations; activation, source writing, and transport creation/release/reassignment are mutating and write-gated. It is not evidence for any unimplemented facade tool/action or live SAP behavior.',
    '',
    '## Projected intent facade',
    '',
    `Status: \`${artifact.projectedFacade.status}\`. ${artifact.projectedFacade.adminToolAliasNote}`,
    '',
    '| Projected tool | Actions | Input-schema UTF-8 bytes |',
    '| --- | --- | ---: |',
    ...artifact.projectedFacade.tools.map((tool) => {
      const measurement = projected.tools.find(
        (entry) => entry.name === tool.name,
      );
      const actions = projectedFacadeToolActions(tool).join(', ');
      return `| \`${tool.name}\` | ${escapeMarkdownCell(actions)} | ${formatNumber(measurement?.inputSchema.utf8Bytes ?? 0)} |`;
    }),
    '',
    'Projection cost is exact only for these benchmark descriptors. It is not the cost of the implemented partial facade measured above, and the complete multi-tool production facade remains unimplemented; production validation text, authorization metadata, schema splitting, and descriptions may be larger or smaller. sap_navigate, sap_quality, sap_activate, and sap_transport remain in this projection as end-state modeling even though partial slices are implemented.',
    '',
    '## Largest current input schemas',
    '',
    '| Current tool | Input-schema UTF-8 bytes | Input-schema characters |',
    '| --- | ---: | ---: |',
    ...largestTools.map(
      (tool) =>
        `| \`${tool.name}\` | ${formatNumber(tool.inputSchema.utf8Bytes)} | ${formatNumber(tool.inputSchema.characters)} |`,
    ),
    '',
  ];
}

function renderMethodologyAndRerunLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  return [
    '## Methodology',
    '',
    `- ${artifact.methodology.surfaceMeasurement}`,
    `- ${artifact.methodology.roundTripBaseline}`,
    `- ${artifact.methodology.tokenEstimate}`,
    `- ${artifact.methodology.facadeProjection}`,
    `- ${artifact.evidenceBoundaries.serializedJson}`,
    '',
    '## Rerun and freshness',
    '',
    '```bash',
    '# Regenerate both artifacts',
    artifact.generatedBy.updateCommand,
    '',
    '# Fail if committed artifacts do not match the current tool surface',
    artifact.generatedBy.checkCommand,
    '```',
    '',
    'The artifacts intentionally contain no timestamp or random content. Any real tool registration, description, or schema change changes the deterministic bytes and fails freshness validation until the artifacts are regenerated.',
    '',
  ];
}

export function renderMarkdownReport(
  artifact: McpErgonomicsBenchmarkArtifact,
): string {
  const lines = [
    ...renderIntroAndHeadlineLines(artifact),
    ...renderCanonicalTaskLines(artifact),
    ...renderProjectionAndLargestSchemaLines(artifact),
    ...renderMethodologyAndRerunLines(artifact),
  ];
  return `${lines.join('\n').trimEnd()}\n`;
}

export function renderJsonArtifact(
  artifact: McpErgonomicsBenchmarkArtifact,
): string {
  return `${JSON.stringify(artifact, null, 2)}\n`;
}
