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

export interface ComparisonMetric {
  baseline: number;
  productionFacade: number;
  reduction: number;
  reductionPercent: number;
}

export interface SurfaceComparison {
  semantics: string;
  toolCount: ComparisonMetric;
  toolsListResultJsonUtf8Bytes: ComparisonMetric;
  inputSchemaUtf8Bytes: ComparisonMetric;
  approximateToolsListTokens: ComparisonMetric & {
    heuristic: string;
  };
  canonicalRoundTrips: {
    baselineTotal: number;
    productionFacadeTotal: number;
    reduction: number;
    reductionPercent: number;
    baselineAveragePerTask: number;
    productionFacadeAveragePerTask: number;
  };
}

export interface CandidateCostMetric {
  baseline: number;
  candidate: number;
  reduction: number;
  reductionPercent: number;
}

export interface SurfaceCostComparison {
  semantics: string;
  toolCount: CandidateCostMetric;
  toolsListResultJsonUtf8Bytes: CandidateCostMetric;
  inputSchemaUtf8Bytes: CandidateCostMetric;
  approximateToolsListTokens: CandidateCostMetric & {
    heuristic: string;
  };
}

/**
 * Initial ratchet schema budgets for the canonical production facade surface.
 *
 * These are initial ratchet budgets, not proof of optimal ergonomics: they
 * exist so the facade cannot silently regress in serialized schema cost.
 * Truthful description cleanup that reduces sizes must keep the same budgets
 * rather than loosening them.
 */
export const FACADE_SCHEMA_BUDGETS = {
  toolsListUtf8Bytes: 40_000,
  toolsListApproximateTokens: 10_000,
  aggregateInputSchemasUtf8Bytes: 32_000,
  aggregateInputSchemasApproximateTokens: 8_000,
  perToolInputSchemaUtf8Bytes: 15_000,
  perToolInputSchemaApproximateTokens: 3_750,
} as const;

export const FACADE_SCHEMA_BUDGET_SEMANTICS =
  'Initial ratchet budgets, not proof of optimal ergonomics. They deterministically prevent silent schema-cost regressions of the canonical production facade surface.';

/** Returns deterministic human-readable budget violation messages. */
export function facadeSchemaBudgetViolations(
  surface: SurfaceMeasurement,
): readonly string[] {
  const violations: string[] = [];
  if (
    surface.toolsListResultJson.utf8Bytes >
    FACADE_SCHEMA_BUDGETS.toolsListUtf8Bytes
  ) {
    violations.push(
      `production facade tools/list serialized JSON is ${surface.toolsListResultJson.utf8Bytes} UTF-8 bytes, exceeding the initial ratchet budget of ${FACADE_SCHEMA_BUDGETS.toolsListUtf8Bytes} bytes`,
    );
  }
  if (
    surface.toolsListResultJson.approximateTokens.tokens >
    FACADE_SCHEMA_BUDGETS.toolsListApproximateTokens
  ) {
    violations.push(
      `production facade tools/list serialized JSON is ${surface.toolsListResultJson.approximateTokens.tokens} approximate heuristic tokens, exceeding the initial ratchet budget of ${FACADE_SCHEMA_BUDGETS.toolsListApproximateTokens} tokens`,
    );
  }
  if (
    surface.inputSchemas.utf8Bytes >
    FACADE_SCHEMA_BUDGETS.aggregateInputSchemasUtf8Bytes
  ) {
    violations.push(
      `production facade aggregate input schemas are ${surface.inputSchemas.utf8Bytes} UTF-8 bytes, exceeding the initial ratchet budget of ${FACADE_SCHEMA_BUDGETS.aggregateInputSchemasUtf8Bytes} bytes`,
    );
  }
  if (
    surface.inputSchemas.approximateTokens.tokens >
    FACADE_SCHEMA_BUDGETS.aggregateInputSchemasApproximateTokens
  ) {
    violations.push(
      `production facade aggregate input schemas are ${surface.inputSchemas.approximateTokens.tokens} approximate heuristic tokens, exceeding the initial ratchet budget of ${FACADE_SCHEMA_BUDGETS.aggregateInputSchemasApproximateTokens} tokens`,
    );
  }
  for (const tool of surface.tools) {
    if (
      tool.inputSchema.utf8Bytes >
      FACADE_SCHEMA_BUDGETS.perToolInputSchemaUtf8Bytes
    ) {
      violations.push(
        `facade tool ${tool.name} input schema is ${tool.inputSchema.utf8Bytes} UTF-8 bytes, exceeding the initial ratchet budget of ${FACADE_SCHEMA_BUDGETS.perToolInputSchemaUtf8Bytes} bytes per tool`,
      );
    }
    if (
      tool.inputSchema.approximateTokens.tokens >
      FACADE_SCHEMA_BUDGETS.perToolInputSchemaApproximateTokens
    ) {
      violations.push(
        `facade tool ${tool.name} input schema is ${tool.inputSchema.approximateTokens.tokens} approximate heuristic tokens, exceeding the initial ratchet budget of ${FACADE_SCHEMA_BUDGETS.perToolInputSchemaApproximateTokens} tokens per tool`,
      );
    }
  }
  return violations;
}

export interface FacadeSchemaBudgetReport {
  semantics: string;
  budgets: typeof FACADE_SCHEMA_BUDGETS;
  measurements: {
    toolsListUtf8Bytes: number;
    toolsListApproximateTokens: number;
    aggregateInputSchemasUtf8Bytes: number;
    aggregateInputSchemasApproximateTokens: number;
    largestPerToolInputSchemaUtf8Bytes: number;
    largestPerToolInputSchemaApproximateTokens: number;
  };
  violations: readonly string[];
}

export interface UncoveredCanonicalStep {
  taskId: string;
  tool: string;
  action: string;
  reason: string;
}

export interface FacadeActionCoverage {
  semantics: string;
  canonicalSteps: {
    totalSteps: number;
    coveredSteps: number;
    uncovered: readonly UncoveredCanonicalStep[];
  };
  implementedActions: Readonly<Record<string, readonly string[]>>;
  intentionallyUnimplemented: {
    actions: Readonly<Record<string, readonly string[]>>;
    note: string;
  };
  projectionOnlyActions: Readonly<Record<string, readonly string[]>>;
  unmodeledImplementedActions: Readonly<Record<string, readonly string[]>>;
}

export interface McpErgonomicsBenchmarkArtifact {
  schemaVersion: 'mcp-ergonomics-benchmark/v5';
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
    productionFacade: string;
    projection: string;
  };
  methodology: {
    surfaceMeasurement: string;
    roundTripBaseline: string;
    tokenEstimate: string;
    facadeProjection: string;
    schemaBudget: string;
  };
  /** The advanced fine-grained-only surface, measured with explicit `full`. */
  fullFineGrainedBaseline: SurfaceMeasurement;
  productionFacade: {
    status: 'implemented_production_default';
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
    schemaBudget: FacadeSchemaBudgetReport;
  };
  facadeActionCoverage: FacadeActionCoverage;
  canonicalTasks: {
    semantics: string;
    taskCount: number;
    coveredTaskCount: number;
    coveragePercent: number;
    tasks: readonly CanonicalTaskBenchmark[];
  };
  optimizedProjection: {
    status: 'optimized_projection_target';
    adminToolAliasNote: string;
    surface: SurfaceMeasurement;
    tools: readonly ProjectedFacadeTool[];
  };
  comparison: SurfaceComparison;
  hyperfocusedSurface: {
    status: 'implemented_explicit_opt_in';
    toolSurface: 'hyperfocused';
    boundary: string;
    surface: SurfaceMeasurement;
    comparisonToFullFineGrainedBaseline: SurfaceCostComparison;
    comparisonToProductionFacade: SurfaceCostComparison;
  };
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function actionEnum(inputSchema: unknown): readonly string[] {
  if (!isRecord(inputSchema)) return [];
  const properties = isRecord(inputSchema.properties)
    ? inputSchema.properties
    : {};
  const action = isRecord(properties.action) ? properties.action : {};
  const values = action.enum;
  return Array.isArray(values) &&
    values.every((value): value is string => typeof value === 'string')
    ? values
    : [];
}

async function withRegisteredSurface<T>(
  toolSurface: McpToolSurface,
  inspect: (result: MeasurableToolListResult) => T,
): Promise<T> {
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
    return inspect(result);
  } finally {
    await client.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

async function measureRegisteredMcpSurface(
  toolSurface: McpToolSurface,
): Promise<SurfaceMeasurement> {
  return await withRegisteredSurface(toolSurface, (result) =>
    measureToolList(result),
  );
}

/**
 * Exact implemented action enums of the production facade surface, captured
 * from the real `tools/list` registration payload. Passing `facade`
 * explicitly isolates this deterministic benchmark from a developer
 * machine's `MCP_TOOL_SURFACE`.
 */
export async function measureProductionFacadeActionEnums(): Promise<
  Readonly<Record<string, readonly string[]>>
> {
  return await withRegisteredSurface('facade', (result) => {
    const entries: Record<string, readonly string[]> = {};
    for (const tool of result.tools) {
      entries[tool.name] = actionEnum(tool.inputSchema);
    }
    return entries;
  });
}

export async function measureFullFineGrainedBaselineSurface(): Promise<SurfaceMeasurement> {
  // `full` is the explicit advanced fine-grained-only escape hatch, measured
  // here as the comparison baseline. Passing it explicitly isolates this
  // deterministic benchmark from a developer machine's MCP_TOOL_SURFACE.
  return await measureRegisteredMcpSurface('full');
}

export async function measureProductionFacadeSurface(): Promise<SurfaceMeasurement> {
  // `facade` is the canonical production default. Passing it explicitly
  // isolates this deterministic benchmark from a developer machine's
  // MCP_TOOL_SURFACE.
  return await measureRegisteredMcpSurface('facade');
}

export async function measureHyperfocusedSurface(): Promise<SurfaceMeasurement> {
  // `hyperfocused` is explicit opt-in, never the default. Passing it
  // explicitly isolates this deterministic benchmark from MCP_TOOL_SURFACE.
  return await measureRegisteredMcpSurface('hyperfocused');
}

function measureOptimizedProjectionSurface(): SurfaceMeasurement {
  const result = {
    tools: PROJECTED_FACADE_TOOLS,
  };
  return measureToolList(result);
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

interface CostPair {
  baseline: number;
  candidate: number;
}

function reductionValues({ baseline, candidate }: CostPair) {
  return {
    reduction: baseline - candidate,
    reductionPercent:
      baseline === 0 ? 0 : round2(((baseline - candidate) / baseline) * 100),
  };
}

function reduction(pair: CostPair) {
  return {
    baseline: pair.baseline,
    productionFacade: pair.candidate,
    ...reductionValues(pair),
  };
}

function candidateReduction(pair: CostPair) {
  return {
    ...pair,
    ...reductionValues(pair),
  };
}

function benchmarkCanonicalTasks(
  baselineToolNames: readonly string[],
): readonly CanonicalTaskBenchmark[] {
  const available = new Set(baselineToolNames);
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
  baseline: SurfaceMeasurement,
  productionFacade: SurfaceMeasurement,
  tasks: readonly CanonicalTaskBenchmark[],
): SurfaceComparison {
  const baselineRoundTrips = tasks.reduce(
    (sum, task) => sum + task.currentRoundTrips,
    0,
  );
  const facadeRoundTrips = tasks.reduce(
    (sum, task) => sum + task.projectedRoundTrips,
    0,
  );
  const roundTrips = reduction({
    baseline: baselineRoundTrips,
    candidate: facadeRoundTrips,
  });

  return {
    semantics:
      'Baseline is the explicit advanced full fine-grained surface; productionFacade is the canonical implemented intent facade surface that is the default production surface. Canonical round trips compare the fine-grained baseline sequence (currentSequence) with the facade sequence (projectedSequence, now implemented by the production facade).',
    toolCount: reduction({
      baseline: baseline.toolCount,
      candidate: productionFacade.toolCount,
    }),
    toolsListResultJsonUtf8Bytes: reduction({
      baseline: baseline.toolsListResultJson.utf8Bytes,
      candidate: productionFacade.toolsListResultJson.utf8Bytes,
    }),
    inputSchemaUtf8Bytes: reduction({
      baseline: baseline.inputSchemas.utf8Bytes,
      candidate: productionFacade.inputSchemas.utf8Bytes,
    }),
    approximateToolsListTokens: {
      ...reduction({
        baseline: baseline.toolsListResultJson.approximateTokens.tokens,
        candidate:
          productionFacade.toolsListResultJson.approximateTokens.tokens,
      }),
      heuristic: `Approximate only: ${TOKEN_HEURISTIC}; tokenization is model-specific.`,
    },
    canonicalRoundTrips: {
      baselineTotal: roundTrips.baseline,
      productionFacadeTotal: roundTrips.productionFacade,
      reduction: roundTrips.reduction,
      reductionPercent: roundTrips.reductionPercent,
      baselineAveragePerTask:
        tasks.length === 0 ? 0 : round2(baselineRoundTrips / tasks.length),
      productionFacadeAveragePerTask:
        tasks.length === 0 ? 0 : round2(facadeRoundTrips / tasks.length),
    },
  };
}

interface SurfaceCostComparisonInput {
  baseline: SurfaceMeasurement;
  candidate: SurfaceMeasurement;
  semantics: string;
}

function compareSurfaceCosts({
  baseline,
  candidate,
  semantics,
}: SurfaceCostComparisonInput): SurfaceCostComparison {
  return {
    semantics,
    toolCount: candidateReduction({
      baseline: baseline.toolCount,
      candidate: candidate.toolCount,
    }),
    toolsListResultJsonUtf8Bytes: candidateReduction({
      baseline: baseline.toolsListResultJson.utf8Bytes,
      candidate: candidate.toolsListResultJson.utf8Bytes,
    }),
    inputSchemaUtf8Bytes: candidateReduction({
      baseline: baseline.inputSchemas.utf8Bytes,
      candidate: candidate.inputSchemas.utf8Bytes,
    }),
    approximateToolsListTokens: {
      ...candidateReduction({
        baseline: baseline.toolsListResultJson.approximateTokens.tokens,
        candidate: candidate.toolsListResultJson.approximateTokens.tokens,
      }),
      heuristic: `Approximate only: ${TOKEN_HEURISTIC}; tokenization is model-specific.`,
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
      'Round trips are minimum MCP tools/call invocations in curated correct scripted sequences. They exclude MCP initialize, tools/list, HTTP session connect/disconnect lifecycle, retries, exploration, and remediation loops.',
    toolSelectionErrorRate:
      'Tool-selection error rate is not measured. Static schema metrics cannot infer how often a real LLM chooses the wrong tool, and this benchmark deliberately does not invent such a metric.',
    serializedJson:
      'Exact byte/character measurements are for deterministic compact JSON.stringify serializations of SDK result objects. In-memory MCP transport does not expose raw wire bytes; no network wire capture is claimed.',
    productionFacade:
      'sap_admin, sap_read, sap_search, sap_navigate, sap_quality, sap_activate, sap_write, and sap_transport are implemented production tools and form the canonical default MCP tool surface. The facade provides complete coverage for the currently modeled projection actions: sap_admin implements every typed projection action except the deliberately unimplemented coarse gcts action; coarse certificates/flp dispatch and generic operation/parameters dispatch are deliberately unimplemented because they weaken validation and write-safety. The facade is canonical for the modeled intent surface; it is not a replacement for every fine-grained/advanced tool, and the fine-grained tools remain available through the explicit full or both surfaces without any capability removal. Composite write actions keep their documented boundaries: creation and clone composites never activate, checkin_apply preserves the shared activation behavior controlled by activate (default true), and composites add no rollback beyond the shared fine-grained behavior. sap_navigate impact is a deterministic client-side references+callers composite, not SAP-native transitive closure. Mutating actions remain write-gated exactly as the fine-grained operations they delegate to: activation requires general write plus activation enablement, transport mutations require transport-mutation enablement, destructive deletes require destructive-delete enablement, and RFC/gCTS external-side-effect actions require external-side-effects enablement; facade unit_tests and atc_run are safe-execute external-execution actions.',
    projection:
      'The optimized projection is a compact end-state schema-cost target only. It is not implemented production behavior, and no implemented facade action is projection-only: every projected canonical scripted step resolves against an implemented production facade action, with the single documented exception that the projected coarse gcts administration action is intentionally excluded and unimplemented. Coarse certificates/flp dispatch and generic operation/parameters dispatch are deliberately absent from both the typed projection and the implementation. The projection descriptors measure a hand-optimized compact schema shape; production validation text, authorization metadata, schema splitting, and descriptions may be larger or smaller.',
  };
}

function benchmarkMethodology(): McpErgonomicsBenchmarkArtifact['methodology'] {
  return {
    surfaceMeasurement:
      'createMcpServer() is connected to an MCP SDK Client using InMemoryTransport for the explicit full fine-grained baseline surface, the explicit facade production surface, and the explicit hyperfocused opt-in surface; clientFactory throws if any handler attempts to acquire an ADT client. The benchmark calls listTools() only. Passing explicit surface modes keeps measurement independent of the developer machine MCP_TOOL_SURFACE.',
    roundTripBaseline:
      'One round trip means one scripted MCP tools/call after initialization. Inputs are assumed correct, object resolution succeeds without retries, and no optional exploratory calls are included.',
    tokenEstimate: `Approximate token estimate uses ${TOKEN_HEURISTIC}. It is a coarse heuristic, not a tokenizer result and not exact for any model.`,
    facadeProjection: `${PROJECTED_FACADE_ADMIN_ALIAS_NOTE} Projected sequences encode explicit composite-intent assumptions task by task and are implemented by the production facade for every canonical scripted step.`,
    schemaBudget: FACADE_SCHEMA_BUDGET_SEMANTICS,
  };
}

function productionFacadeMeasurement(
  surface: SurfaceMeasurement,
): McpErgonomicsBenchmarkArtifact['productionFacade'] {
  const violations = facadeSchemaBudgetViolations(surface);
  return {
    status: 'implemented_production_default',
    toolSurface: 'facade',
    implementedTools: IMPLEMENTED_FACADE_TOOLS,
    boundary:
      'Measured through the real registration path in facade mode, which is the default production surface. The facade is canonical for the modeled intent surface and implements complete coverage for the currently modeled projection actions: sap_admin implements connect/disconnect session lifecycle control, read-only system_info/discovery, typed flp_list_catalogs/flp_list_groups/flp_list_tiles/flp_get_tile and certificates_list_pses/certificates_list reads, write/destructive-delete-gated certificates_upload/certificates_delete mutations, external-side-effects-gated rfc invocation, typed read-only gcts_list_repos/gcts_get_repo/gcts_list_branches/gcts_log/gcts_config_get/gcts_config_list actions, typed write-gated gcts_config_set/gcts_config_unset mutations, typed transport-mutation-gated gcts_create_branch/gcts_checkout_branch/gcts_switch_branch mutations, typed transport-mutation-gated gcts_create_repo/gcts_clone_repo/gcts_pull repository mutations, destructive-delete-gated gcts_delete_repo/gcts_delete_branch, and external-side-effects-gated gcts_commit/gcts_push. The coarse gcts action is deliberately unimplemented and unlisted mutating gCTS operations fail closed; coarse certificates/flp dispatch and generic operation/parameters dispatch are deliberately absent. sap_transport implements the read-only inspect_current/list/inspect/objects/metadata inspection slice plus write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete. sap_write implements create_object_with_source, update_source/edit_method, write-gated destructive delete_object, write-gated clone_object, and checkin_dry_run/checkin_apply; composite creation/clone actions never activate, checkin_apply preserves the shared activation behavior controlled by activate (default true), and composites add no rollback beyond the shared fine-grained behavior. sap_quality implements syntax_check, local-only lint, local-only lint_and_fix, local-only list_rules, safe-execute unit_tests, and safe-execute atc_run. sap_activate implements object/objects/package, mutates SAP repository state, and requires explicit write and activation policy enablement. sap_navigate impact is a deterministic client-side references+callers composite, not SAP-native transitive closure. This is not evidence for live SAP behavior.',
    surface,
    schemaBudget: {
      semantics: FACADE_SCHEMA_BUDGET_SEMANTICS,
      budgets: FACADE_SCHEMA_BUDGETS,
      measurements: {
        toolsListUtf8Bytes: surface.toolsListResultJson.utf8Bytes,
        toolsListApproximateTokens:
          surface.toolsListResultJson.approximateTokens.tokens,
        aggregateInputSchemasUtf8Bytes: surface.inputSchemas.utf8Bytes,
        aggregateInputSchemasApproximateTokens:
          surface.inputSchemas.approximateTokens.tokens,
        largestPerToolInputSchemaUtf8Bytes: Math.max(
          ...surface.tools.map((tool) => tool.inputSchema.utf8Bytes),
        ),
        largestPerToolInputSchemaApproximateTokens: Math.max(
          ...surface.tools.map(
            (tool) => tool.inputSchema.approximateTokens.tokens,
          ),
        ),
      },
      violations,
    },
  };
}

const INTENTIONALLY_UNIMPLEMENTED_ACTIONS: Readonly<
  Record<string, readonly string[]>
> = {
  sap_admin: ['gcts'],
};

const INTENTIONALLY_UNIMPLEMENTED_NOTE =
  'The projected coarse gcts action is intentionally excluded and unimplemented: gCTS operations are exposed as exact typed actions instead, and unlisted mutating gCTS operations fail closed. Coarse certificates dispatch and coarse flp dispatch are deliberately unimplemented in both the projection and the implementation. Generic operation/parameters dispatch is deliberately unimplemented in both the projection and the implementation because it weakens validation and write-safety. These exclusions are design decisions, not missing coverage.';

function computeFacadeActionCoverage(
  implementedActions: Readonly<Record<string, readonly string[]>>,
  tasks: readonly Pick<CanonicalAgentTask, 'id' | 'projectedSequence'>[],
): FacadeActionCoverage {
  const uncovered: UncoveredCanonicalStep[] = [];
  let totalSteps = 0;
  for (const task of tasks) {
    for (const step of task.projectedSequence) {
      totalSteps += 1;
      const enums = implementedActions[step.tool];
      if (enums === undefined) {
        uncovered.push({
          taskId: task.id,
          tool: step.tool,
          action: step.action,
          reason: `${step.tool} is absent from the implemented production facade tools/list surface`,
        });
      } else if (!enums.includes(step.action)) {
        uncovered.push({
          taskId: task.id,
          tool: step.tool,
          action: step.action,
          reason: `${step.action} is absent from the implemented ${step.tool} tools/list action enum`,
        });
      }
    }
  }

  const projectionOnly: Record<string, readonly string[]> = {};
  for (const tool of PROJECTED_FACADE_TOOLS) {
    const implemented = new Set(implementedActions[tool.name] ?? []);
    const intentional = new Set(
      INTENTIONALLY_UNIMPLEMENTED_ACTIONS[tool.name] ?? [],
    );
    const missing = projectedFacadeToolActions(tool).filter(
      (action) => !implemented.has(action) && !intentional.has(action),
    );
    projectionOnly[tool.name] = missing;
  }

  const unmodeledImplemented: Record<string, readonly string[]> = {};
  for (const [toolName, actions] of Object.entries(implementedActions)) {
    const projectedTool = PROJECTED_FACADE_TOOLS.find(
      (tool) => tool.name === toolName,
    );
    const projected = new Set(
      projectedTool ? projectedFacadeToolActions(projectedTool) : [],
    );
    unmodeledImplemented[toolName] = actions.filter(
      (action) => !projected.has(action),
    );
  }

  return {
    semantics:
      'Mechanical coverage proof: for every canonical projected step the referenced facade tool must exist in the implemented production facade tools/list surface and its action must be present in that tool actual tools/list action enum. projectionOnlyActions compares the optimized projection action enums against the implemented typed actions after excluding documented intentionally unimplemented actions; an empty list means the projection models no action that the production facade lacks beyond intentional exclusions. unmodeledImplementedActions is the reverse comparison: an empty list means the production facade implements no action absent from the optimized projection action model.',
    canonicalSteps: {
      totalSteps,
      coveredSteps: totalSteps - uncovered.length,
      uncovered,
    },
    implementedActions,
    intentionallyUnimplemented: {
      actions: INTENTIONALLY_UNIMPLEMENTED_ACTIONS,
      note: INTENTIONALLY_UNIMPLEMENTED_NOTE,
    },
    projectionOnlyActions: projectionOnly,
    unmodeledImplementedActions: unmodeledImplemented,
  };
}

function actionMismatchFailures(
  actionsByTool: Readonly<Record<string, readonly string[]>>,
  formatFailure: (tool: string, actions: readonly string[]) => string,
): readonly string[] {
  return Object.entries(actionsByTool)
    .filter(([, actions]) => actions.length > 0)
    .map(([tool, actions]) => formatFailure(tool, actions));
}

/** Deterministic production/projection action-coverage failures. */
export function facadeActionCoverageFailures(
  coverage: FacadeActionCoverage,
): readonly string[] {
  return [
    ...coverage.canonicalSteps.uncovered.map(
      (step) =>
        `canonical scripted step ${step.taskId} → ${step.tool}(${step.action}) is uncovered: ${step.reason}`,
    ),
    ...actionMismatchFailures(
      coverage.projectionOnlyActions,
      (tool, actions) =>
        `optimized projection actions for ${tool} are missing from the production facade beyond documented intentional exclusions: ${actions.join(', ')}`,
    ),
    ...actionMismatchFailures(
      coverage.unmodeledImplementedActions,
      (tool, actions) =>
        `production facade actions for ${tool} are absent from the optimized projection action model: ${actions.join(', ')}`,
    ),
  ];
}

function baselineCoverageText(task: CanonicalTaskBenchmark): string {
  if (task.currentCoverage.covered) return 'covered';
  return `missing ${task.currentCoverage.missingTools.join(', ')}`;
}

function canonicalTaskSummary(
  tasks: readonly CanonicalTaskBenchmark[],
): McpErgonomicsBenchmarkArtifact['canonicalTasks'] {
  const coveredTaskCount = tasks.filter(
    (task) => task.currentCoverage.covered,
  ).length;
  return {
    semantics:
      'currentSequence is the fine-grained baseline sequence measured against the explicit full surface. projectedSequence is the facade sequence; the field name is retained for historical continuity, but every referenced action is implemented by the canonical production facade (see facadeActionCoverage).',
    taskCount: tasks.length,
    coveredTaskCount,
    coveragePercent: round2((coveredTaskCount / tasks.length) * 100),
    tasks,
  };
}

export function buildArtifact(
  baselineSurface: SurfaceMeasurement,
  productionFacadeSurface: SurfaceMeasurement,
  implementedActions: Readonly<Record<string, readonly string[]>>,
  hyperfocusedSurfaceMeasurement: SurfaceMeasurement,
): McpErgonomicsBenchmarkArtifact {
  const optimizedProjectionSurface = measureOptimizedProjectionSurface();
  const tasks = benchmarkCanonicalTasks(baselineSurface.toolNames);

  return {
    schemaVersion: 'mcp-ergonomics-benchmark/v5',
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
    fullFineGrainedBaseline: baselineSurface,
    productionFacade: productionFacadeMeasurement(productionFacadeSurface),
    facadeActionCoverage: computeFacadeActionCoverage(
      implementedActions,
      CANONICAL_AGENT_TASKS,
    ),
    canonicalTasks: canonicalTaskSummary(tasks),
    optimizedProjection: {
      status: 'optimized_projection_target',
      adminToolAliasNote: PROJECTED_FACADE_ADMIN_ALIAS_NOTE,
      surface: optimizedProjectionSurface,
      tools: PROJECTED_FACADE_TOOLS,
    },
    comparison: compareSurfaces(
      baselineSurface,
      productionFacadeSurface,
      tasks,
    ),
    hyperfocusedSurface: {
      status: 'implemented_explicit_opt_in',
      toolSurface: 'hyperfocused',
      boundary:
        'Measured through the real registration path in explicit hyperfocused mode. This opt-in surface advertises exactly one sap tool with a compact discovery schema; runtime dispatch still validates through canonical facade schemas and implementations. The schema optimizes discovery token cost, not schema guidance. Destination/scoped execution is unsupported in this slice. This is not evidence for live SAP behavior.',
      surface: hyperfocusedSurfaceMeasurement,
      comparisonToFullFineGrainedBaseline: compareSurfaceCosts({
        baseline: baselineSurface,
        candidate: hyperfocusedSurfaceMeasurement,
        semantics:
          'Cost comparison from the explicit full fine-grained baseline to the explicit hyperfocused opt-in surface. Round-trip comparison is intentionally absent here: hyperfocused reuses facade implementations, which can reduce round trips relative to the full baseline; this section measures discovery cost only.',
      }),
      comparisonToProductionFacade: compareSurfaceCosts({
        baseline: productionFacadeSurface,
        candidate: hyperfocusedSurfaceMeasurement,
        semantics:
          'Cost comparison from the canonical facade default surface to the explicit hyperfocused opt-in surface. Positive reductions mean hyperfocused is smaller; round trips are unchanged relative to the facade because dispatch reuses facade implementations, so this section measures discovery cost only.',
      }),
    },
  };
}

export async function generateBenchmarkArtifact(): Promise<McpErgonomicsBenchmarkArtifact> {
  const baselineSurface = await measureFullFineGrainedBaselineSurface();
  const productionFacadeSurface = await measureProductionFacadeSurface();
  const implementedActions = await measureProductionFacadeActionEnums();
  const hyperfocusedSurface = await measureHyperfocusedSurface();
  return buildArtifact(
    baselineSurface,
    productionFacadeSurface,
    implementedActions,
    hyperfocusedSurface,
  );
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
  baseline: number,
  productionFacade: number,
  reductionPercent: number,
): string {
  return `| ${label} | ${formatNumber(baseline)} | ${formatNumber(productionFacade)} | ${formatNumber(baseline - productionFacade)} | ${formatNumber(reductionPercent)}% |`;
}

function headlineComparisonRows(
  comparison: McpErgonomicsBenchmarkArtifact['comparison'],
): string[] {
  return [
    comparisonRow(
      'Advertised tools',
      comparison.toolCount.baseline,
      comparison.toolCount.productionFacade,
      comparison.toolCount.reductionPercent,
    ),
    comparisonRow(
      'Compact tools/list result UTF-8 bytes',
      comparison.toolsListResultJsonUtf8Bytes.baseline,
      comparison.toolsListResultJsonUtf8Bytes.productionFacade,
      comparison.toolsListResultJsonUtf8Bytes.reductionPercent,
    ),
    comparisonRow(
      'Input-schema UTF-8 bytes',
      comparison.inputSchemaUtf8Bytes.baseline,
      comparison.inputSchemaUtf8Bytes.productionFacade,
      comparison.inputSchemaUtf8Bytes.reductionPercent,
    ),
    comparisonRow(
      'Approximate tools/list tokens (heuristic)',
      comparison.approximateToolsListTokens.baseline,
      comparison.approximateToolsListTokens.productionFacade,
      comparison.approximateToolsListTokens.reductionPercent,
    ),
    comparisonRow(
      'Canonical scripted round trips (sum)',
      comparison.canonicalRoundTrips.baselineTotal,
      comparison.canonicalRoundTrips.productionFacadeTotal,
      comparison.canonicalRoundTrips.reductionPercent,
    ),
  ];
}

function renderIntroAndHeadlineLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  const baseline = artifact.fullFineGrainedBaseline;
  return [
    '---',
    'title: MCP ergonomics benchmark',
    'description: Deterministic offline comparison of the explicit advanced full fine-grained MCP tool surface, the canonical implemented production facade (the default surface), the explicit hyperfocused opt-in surface, and an optimized projection of the end-state compact facade schema shape.',
    '---',
    '',
    '# MCP ergonomics benchmark',
    '',
    '> **Evidence boundaries — read before using these numbers.**',
    `> - ${artifact.evidenceBoundaries.noLiveSapValidation}`,
    `> - ${artifact.evidenceBoundaries.scriptedRoundTrips}`,
    `> - ${artifact.evidenceBoundaries.toolSelectionErrorRate}`,
    `> - ${artifact.evidenceBoundaries.productionFacade}`,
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
    '| Metric | Full fine-grained baseline | Production facade (default) | Reduction | Reduction % |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...headlineComparisonRows(artifact.comparison),
    '',
    artifact.comparison.semantics,
    '',
    '### Hyperfocused opt-in surface measurements',
    '',
    '| Comparison | Advertised tools | tools/list UTF-8 bytes | Input-schema UTF-8 bytes | Approximate tools/list tokens |',
    '| --- | ---: | ---: | ---: | ---: |',
    `| Reduction from full baseline | ${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.toolCount.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.toolCount.reductionPercent)}%) | ${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.toolsListResultJsonUtf8Bytes.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.toolsListResultJsonUtf8Bytes.reductionPercent)}%) | ${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.inputSchemaUtf8Bytes.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.inputSchemaUtf8Bytes.reductionPercent)}%) | ${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.approximateToolsListTokens.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToFullFineGrainedBaseline.approximateToolsListTokens.reductionPercent)}%) |`,
    `| Reduction from production facade | ${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.toolCount.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.toolCount.reductionPercent)}%) | ${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.toolsListResultJsonUtf8Bytes.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.toolsListResultJsonUtf8Bytes.reductionPercent)}%) | ${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.inputSchemaUtf8Bytes.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.inputSchemaUtf8Bytes.reductionPercent)}%) | ${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.approximateToolsListTokens.reduction)} (${formatNumber(artifact.hyperfocusedSurface.comparisonToProductionFacade.approximateToolsListTokens.reductionPercent)}%) |`,
    '',
    `Hyperfocused advertises **${artifact.hyperfocusedSurface.surface.toolCount} tool** with a compact serialized tools/list result of **${formatNumber(artifact.hyperfocusedSurface.surface.toolsListResultJson.utf8Bytes)} UTF-8 bytes** and aggregate input schemas of **${formatNumber(artifact.hyperfocusedSurface.surface.inputSchemas.utf8Bytes)} UTF-8 bytes**. ${artifact.hyperfocusedSurface.boundary}`,
    '',
    `The full fine-grained baseline advertises **${baseline.toolCount} tools**. Its compact serialized \`tools/list\` result is **${formatNumber(baseline.toolsListResultJson.utf8Bytes)} UTF-8 bytes** / **${formatNumber(baseline.toolsListResultJson.characters)} Unicode characters**; per-tool input schemas sum to **${formatNumber(baseline.inputSchemas.utf8Bytes)} UTF-8 bytes** / **${formatNumber(baseline.inputSchemas.characters)} Unicode characters**.`,
    '',
    `Baseline compact \`tools/list\` SHA-256 digest: \`${baseline.toolsListResultJson.sha256}\`. This fingerprint detects equal-length schema or description mutations that byte counts alone cannot distinguish.`,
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
    artifact.canonicalTasks.semantics,
    '',
    `Canonical coverage: **${artifact.canonicalTasks.coveredTaskCount}/${artifact.canonicalTasks.taskCount} tasks fully covered** by tools advertised in the full fine-grained baseline surface (${formatNumber(artifact.canonicalTasks.coveragePercent)}%).`,
    '',
    '| Task | Fine-grained baseline sequence | Baseline round trips | Facade sequence | Facade round trips | Composition note |',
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
      `- **Baseline coverage:** ${baselineCoverageText(task)}`,
      '- **Baseline sequence evidence:**',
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

function renderFacadeActionCoverageLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  const coverage = artifact.facadeActionCoverage;
  const lines = [
    '## Production facade action coverage',
    '',
    coverage.semantics,
    '',
    `Canonical scripted steps covered by the implemented production facade: **${coverage.canonicalSteps.coveredSteps}/${coverage.canonicalSteps.totalSteps}**.`,
    '',
  ];
  if (coverage.canonicalSteps.uncovered.length > 0) {
    lines.push(
      '| Uncovered step | Reason |',
      '| --- | --- |',
      ...coverage.canonicalSteps.uncovered.map(
        (step) =>
          `| \`${step.taskId}\` → \`${step.tool}(${step.action})\` | ${escapeMarkdownCell(step.reason)} |`,
      ),
      '',
    );
  }
  lines.push(
    '| Facade tool | Implemented actions (actual tools/list enum) |',
    '| --- | --- |',
    ...Object.entries(coverage.implementedActions).map(
      ([tool, actions]) =>
        `| \`${tool}\` | ${escapeMarkdownCell(actions.join(', '))} |`,
    ),
    '',
    coverage.intentionallyUnimplemented.note,
    '',
    ...Object.entries(coverage.projectionOnlyActions).flatMap(
      ([tool, actions]) =>
        actions.length === 0
          ? []
          : [
              `Projection-only actions for \`${tool}\` beyond intentional exclusions: ${actions.join(', ')}.`,
              '',
            ],
    ),
    ...Object.entries(coverage.unmodeledImplementedActions).flatMap(
      ([tool, actions]) =>
        actions.length === 0
          ? []
          : [
              `Implemented production actions for \`${tool}\` absent from the optimized projection model: ${actions.join(', ')}.`,
              '',
            ],
    ),
  );
  return lines;
}

function renderSchemaBudgetLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  const budget = artifact.productionFacade.schemaBudget;
  return [
    '## Production facade schema budget',
    '',
    budget.semantics,
    '',
    '| Measurement | Value | Budget |',
    '| --- | ---: | ---: |',
    `| tools/list serialized UTF-8 bytes | ${formatNumber(budget.measurements.toolsListUtf8Bytes)} | ${formatNumber(budget.budgets.toolsListUtf8Bytes)} |`,
    `| tools/list approximate heuristic tokens | ${formatNumber(budget.measurements.toolsListApproximateTokens)} | ${formatNumber(budget.budgets.toolsListApproximateTokens)} |`,
    `| Aggregate input-schema UTF-8 bytes | ${formatNumber(budget.measurements.aggregateInputSchemasUtf8Bytes)} | ${formatNumber(budget.budgets.aggregateInputSchemasUtf8Bytes)} |`,
    `| Aggregate input-schema approximate heuristic tokens | ${formatNumber(budget.measurements.aggregateInputSchemasApproximateTokens)} | ${formatNumber(budget.budgets.aggregateInputSchemasApproximateTokens)} |`,
    `| Largest per-tool input-schema UTF-8 bytes | ${formatNumber(budget.measurements.largestPerToolInputSchemaUtf8Bytes)} | ${formatNumber(budget.budgets.perToolInputSchemaUtf8Bytes)} |`,
    `| Largest per-tool input-schema approximate heuristic tokens | ${formatNumber(budget.measurements.largestPerToolInputSchemaApproximateTokens)} | ${formatNumber(budget.budgets.perToolInputSchemaApproximateTokens)} |`,
    '',
    renderSchemaBudgetStatus(budget.violations),
    '',
  ];
}

function renderSchemaBudgetStatus(violations: readonly string[]): string {
  if (violations.length === 0) return 'All initial ratchet budgets are met.';
  const items = violations.map((violation) => `- ${violation}`).join('\n');
  return `Budget violations:\n\n${items}`;
}

function renderProjectionAndLargestSchemaLines(
  artifact: McpErgonomicsBenchmarkArtifact,
): string[] {
  const projected = artifact.optimizedProjection.surface;
  const largestTools = [...artifact.fullFineGrainedBaseline.tools]
    .sort((a, b) => b.inputSchema.utf8Bytes - a.inputSchema.utf8Bytes)
    .slice(0, 10);
  const implemented = artifact.productionFacade.surface;
  const implementedToolNames = implemented.toolNames
    .map((name) => `\`${name}\``)
    .join(', ');
  return [
    '## Implemented production facade (default surface)',
    '',
    `Status: \`${artifact.productionFacade.status}\`. ${artifact.productionFacade.boundary}`,
    '',
    `The canonical \`facade\` surface — the default production surface — advertises **${implemented.toolCount} tools**: ${implementedToolNames}. Its compact serialized \`tools/list\` result is **${formatNumber(implemented.toolsListResultJson.utf8Bytes)} UTF-8 bytes** / **${formatNumber(implemented.toolsListResultJson.characters)} Unicode characters**; per-tool input schemas sum to **${formatNumber(implemented.inputSchemas.utf8Bytes)} UTF-8 bytes** / **${formatNumber(implemented.inputSchemas.characters)} Unicode characters**.`,
    '',
    '| Production facade tool | Input-schema UTF-8 bytes | Input-schema characters |',
    '| --- | ---: | ---: |',
    ...implemented.tools.map(
      (tool) =>
        `| \`${tool.name}\` | ${formatNumber(tool.inputSchema.utf8Bytes)} | ${formatNumber(tool.inputSchema.characters)} |`,
    ),
    '',
    'This measurement is real production registration evidence for the implemented canonical facade surface. It is not evidence for live SAP behavior, and the facade does not replace the fine-grained/advanced tools, which remain available through the explicit `full` or `both` surfaces.',
    '',
    '## Optimized projection target',
    '',
    `Status: \`${artifact.optimizedProjection.status}\`. ${artifact.optimizedProjection.adminToolAliasNote}`,
    '',
    '| Projected tool | Actions | Input-schema UTF-8 bytes |',
    '| --- | --- | ---: |',
    ...artifact.optimizedProjection.tools.map((tool) => {
      const measurement = projected.tools.find(
        (entry) => entry.name === tool.name,
      );
      const actions = projectedFacadeToolActions(tool).join(', ');
      return `| \`${tool.name}\` | ${escapeMarkdownCell(actions)} | ${formatNumber(measurement?.inputSchema.utf8Bytes ?? 0)} |`;
    }),
    '',
    'The optimized projection is a compact end-state schema-cost target only. It is not the implemented production facade measured above, and no implemented facade action is projection-only; production validation text, authorization metadata, schema splitting, and descriptions may be larger or smaller.',
    '',
    '## Largest baseline input schemas',
    '',
    '| Baseline tool | Input-schema UTF-8 bytes | Input-schema characters |',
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
    `- ${artifact.methodology.schemaBudget}`,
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
    ...renderFacadeActionCoverageLines(artifact),
    ...renderSchemaBudgetLines(artifact),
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
