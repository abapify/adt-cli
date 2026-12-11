import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, it } from 'vitest';
import {
  buildArtifact,
  facadeActionCoverageFailures,
  FACADE_SCHEMA_BUDGETS,
  facadeSchemaBudgetViolations,
  generateBenchmarkArtifact,
  measureProductionFacadeActionEnums,
  measureProductionFacadeSurface,
  measureHyperfocusedSurface,
  measureToolList,
  renderJsonArtifact,
  renderMarkdownReport,
  type McpErgonomicsBenchmarkArtifact,
} from '../src/benchmark/runner';
import { benchmarkOutputPaths } from '../src/benchmark/run';
import {
  PROJECTED_FACADE_TOOLS,
  projectedFacadeToolActions,
} from '../src/benchmark/facade-projection';
import type { CanonicalAgentTask } from '../src/benchmark/canonical-tasks';

const repositoryRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

let artifact: McpErgonomicsBenchmarkArtifact | undefined;

beforeAll(async () => {
  artifact = await generateBenchmarkArtifact();
});

function benchmarkArtifact(): McpErgonomicsBenchmarkArtifact {
  assert.ok(artifact);
  return artifact;
}

describe('MCP ergonomics benchmark', () => {
  it('defines 10-15 canonical tasks with complete baseline coverage', async () => {
    const current = await benchmarkArtifact();
    assert.ok(current.canonicalTasks.taskCount >= 10);
    assert.ok(current.canonicalTasks.taskCount <= 15);
    assert.equal(
      current.canonicalTasks.coveredTaskCount,
      current.canonicalTasks.taskCount,
    );
    assert.equal(current.canonicalTasks.coveragePercent, 100);

    const categories = new Set(
      current.canonicalTasks.tasks.map((task) => task.category),
    );
    const requiredCategories: readonly CanonicalAgentTask['category'][] = [
      'read',
      'search',
      'write',
      'activation',
      'quality',
      'transport',
      'object-creation',
      'checkin',
      'navigation',
    ];
    for (const category of requiredCategories) {
      assert.ok(
        categories.has(category),
        `missing canonical category ${category}`,
      );
    }
  });

  it('keeps canonical evidence paths connected to repository files', async () => {
    const current = await benchmarkArtifact();
    for (const task of current.canonicalTasks.tasks) {
      for (const step of task.currentSequence) {
        assert.ok(step.evidence.length > 0, `${task.id}/${step.tool}`);
        for (const evidence of step.evidence) {
          const absolutePath = resolve(repositoryRoot, evidence.path);
          assert.ok(
            existsSync(absolutePath),
            `${task.id}/${step.tool} missing evidence path ${evidence.path}`,
          );
          if (
            evidence.kind === 'implementation' ||
            evidence.kind === 'integration-test'
          ) {
            const source = await readFile(absolutePath, 'utf8');
            assert.ok(
              source.includes(step.tool),
              `${evidence.path} no longer names ${step.tool}`,
            );
          }
        }
      }
    }
  });

  it('measures the implemented production facade as the canonical default surface', async () => {
    const current = await benchmarkArtifact();
    assert.equal(current.schemaVersion, 'mcp-ergonomics-benchmark/v5');
    assert.equal(
      current.productionFacade.status,
      'implemented_production_default',
    );
    assert.deepEqual([...current.productionFacade.surface.toolNames].sort(), [
      'sap_activate',
      'sap_admin',
      'sap_navigate',
      'sap_quality',
      'sap_read',
      'sap_search',
      'sap_transport',
      'sap_write',
    ]);
    assert.deepEqual(current.productionFacade.implementedTools, [
      'sap_admin',
      'sap_read',
      'sap_search',
      'sap_navigate',
      'sap_quality',
      'sap_activate',
      'sap_write',
      'sap_transport',
    ]);
    assert.equal(
      current.optimizedProjection.status,
      'optimized_projection_target',
    );
    const facadeNames = new Set(current.productionFacade.surface.toolNames);
    for (const projected of PROJECTED_FACADE_TOOLS) {
      assert.equal(
        facadeNames.has(projected.name),
        true,
        `${projected.name} must exist in the implemented production facade surface`,
      );
    }
    // The full fine-grained baseline is the advanced escape hatch surface and
    // must not advertise facade tools.
    const baselineNames = new Set(current.fullFineGrainedBaseline.toolNames);
    for (const projected of PROJECTED_FACADE_TOOLS) {
      assert.equal(
        baselineNames.has(projected.name),
        false,
        `${projected.name} unexpectedly exists in the full fine-grained baseline surface`,
      );
    }
    assert.match(
      current.evidenceBoundaries.productionFacade,
      /canonical default MCP tool surface/i,
    );
    assert.match(
      current.evidenceBoundaries.productionFacade,
      /complete coverage for the currently modeled projection actions/i,
    );
    assert.match(
      current.evidenceBoundaries.productionFacade,
      /deliberately unimplemented coarse gcts action/i,
    );
    assert.match(
      current.evidenceBoundaries.productionFacade,
      /not a replacement for every fine-grained\/advanced tool/i,
    );
    assert.match(
      current.evidenceBoundaries.productionFacade,
      /client-side references\+callers composite, not SAP-native transitive closure/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /compact end-state schema-cost target only/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /no implemented facade action is projection-only/i,
    );
    assert.doesNotMatch(
      current.evidenceBoundaries.productionFacade,
      /partial and experimental/i,
    );
    assert.doesNotMatch(
      current.evidenceBoundaries.projection,
      /projection data only/i,
    );
    assert.match(
      current.evidenceBoundaries.toolSelectionErrorRate,
      /not measured/i,
    );
  });

  it('proves canonical projected step coverage against actual tools/list action enums', async () => {
    const current = await benchmarkArtifact();
    const coverage = current.facadeActionCoverage;
    assert.ok(coverage.canonicalSteps.totalSteps > 0);
    assert.equal(
      coverage.canonicalSteps.coveredSteps,
      coverage.canonicalSteps.totalSteps,
      `uncovered canonical steps: ${JSON.stringify(coverage.canonicalSteps.uncovered)}`,
    );
    assert.deepEqual(coverage.canonicalSteps.uncovered, []);

    // The artifact-implemented enums must come from the real tools/list
    // registration payload, not hand-maintained copies.
    const liveEnums = await measureProductionFacadeActionEnums();
    assert.deepEqual(coverage.implementedActions, liveEnums);

    // Every canonical projected step resolves mechanically against the enum.
    for (const task of current.canonicalTasks.tasks) {
      for (const step of task.projectedSequence) {
        const enums = coverage.implementedActions[step.tool];
        assert.ok(
          enums,
          `${task.id}: ${step.tool} missing from facade surface`,
        );
        assert.ok(
          enums.includes(step.action),
          `${task.id}: ${step.action} missing from ${step.tool} implemented enum`,
        );
      }
    }
  });

  it('documents coarse gcts as intentionally unimplemented without counting it as missing coverage', async () => {
    const current = await benchmarkArtifact();
    const coverage = current.facadeActionCoverage;
    assert.deepEqual(coverage.intentionallyUnimplemented.actions, {
      sap_admin: ['gcts'],
    });
    assert.match(
      coverage.intentionallyUnimplemented.note,
      /intentionally excluded and unimplemented/i,
    );
    assert.match(
      coverage.intentionallyUnimplemented.note,
      /generic operation\/parameters dispatch is deliberately unimplemented/i,
    );
    const optimizedAdmin = current.optimizedProjection.tools.find(
      (tool) => tool.name === 'sap_admin',
    );
    assert.ok(optimizedAdmin);
    assert.equal(
      'operation' in (optimizedAdmin.inputSchema.properties ?? {}),
      false,
      'optimized sap_admin projection must not carry a generic operation dispatch field',
    );
    assert.equal(
      'parameters' in (optimizedAdmin.inputSchema.properties ?? {}),
      true,
      'optimized sap_admin projection retains object-valued RFC parameters',
    );
    // sap_admin implements every typed projection action except coarse gcts.
    const admin = PROJECTED_FACADE_TOOLS.find(
      (tool) => tool.name === 'sap_admin',
    );
    assert.ok(admin);
    const implementedAdmin = new Set(
      coverage.implementedActions.sap_admin ?? [],
    );
    for (const action of projectedFacadeToolActions(admin)) {
      if (action === 'gcts') continue;
      assert.ok(
        implementedAdmin.has(action),
        `sap_admin typed projection action ${action} is not implemented`,
      );
    }
    const typedProjectedAdminActions = projectedFacadeToolActions(admin)
      .filter((action) => action !== 'gcts')
      .sort();
    assert.deepEqual(
      [...implementedAdmin].sort(),
      typedProjectedAdminActions,
      'sap_admin implemented typed actions must exactly match the projection after the intentional coarse gcts exclusion',
    );
    // Beyond intentional exclusions the projection models nothing the
    // production facade lacks.
    for (const [tool, actions] of Object.entries(
      coverage.projectionOnlyActions,
    )) {
      assert.deepEqual(
        actions,
        [],
        `${tool} projection-only actions beyond intentional exclusions: ${actions.join(', ')}`,
      );
    }
    for (const [tool, actions] of Object.entries(
      coverage.unmodeledImplementedActions,
    )) {
      assert.deepEqual(
        actions,
        [],
        `${tool} implemented actions absent from the optimized projection model: ${actions.join(', ')}`,
      );
    }
    assert.deepEqual(facadeActionCoverageFailures(coverage), []);
  });

  it('reports deterministic facade action coverage failures', () => {
    const failures = facadeActionCoverageFailures({
      semantics: 'test',
      canonicalSteps: {
        totalSteps: 1,
        coveredSteps: 0,
        uncovered: [
          {
            taskId: 'task',
            tool: 'sap_write',
            action: 'missing',
            reason: 'missing is absent',
          },
        ],
      },
      implementedActions: {},
      intentionallyUnimplemented: { actions: {}, note: 'test' },
      projectionOnlyActions: { sap_write: ['projected_only'] },
      unmodeledImplementedActions: { sap_write: ['implemented_only'] },
    });
    assert.deepEqual(failures, [
      'canonical scripted step task → sap_write(missing) is uncovered: missing is absent',
      'optimized projection actions for sap_write are missing from the production facade beyond documented intentional exclusions: projected_only',
      'production facade actions for sap_write are absent from the optimized projection action model: implemented_only',
    ]);
  });

  it('enforces the initial ratchet schema budgets for the production facade', async () => {
    const current = await benchmarkArtifact();
    const surface = current.productionFacade.surface;
    assert.deepEqual(facadeSchemaBudgetViolations(surface), []);
    assert.deepEqual(current.productionFacade.schemaBudget.violations, []);
    assert.match(
      current.productionFacade.schemaBudget.semantics,
      /initial ratchet budgets, not proof of optimal ergonomics/i,
    );
    assert.ok(
      surface.toolsListResultJson.utf8Bytes <=
        FACADE_SCHEMA_BUDGETS.toolsListUtf8Bytes,
      `tools/list ${surface.toolsListResultJson.utf8Bytes} bytes exceeds ${FACADE_SCHEMA_BUDGETS.toolsListUtf8Bytes}`,
    );
    assert.ok(
      surface.toolsListResultJson.approximateTokens.tokens <=
        FACADE_SCHEMA_BUDGETS.toolsListApproximateTokens,
    );
    assert.ok(
      surface.inputSchemas.utf8Bytes <=
        FACADE_SCHEMA_BUDGETS.aggregateInputSchemasUtf8Bytes,
    );
    assert.ok(
      surface.inputSchemas.approximateTokens.tokens <=
        FACADE_SCHEMA_BUDGETS.aggregateInputSchemasApproximateTokens,
    );
    for (const tool of surface.tools) {
      assert.ok(
        tool.inputSchema.utf8Bytes <=
          FACADE_SCHEMA_BUDGETS.perToolInputSchemaUtf8Bytes,
        `${tool.name} input schema ${tool.inputSchema.utf8Bytes} bytes exceeds ${FACADE_SCHEMA_BUDGETS.perToolInputSchemaUtf8Bytes}`,
      );
      assert.ok(
        tool.inputSchema.approximateTokens.tokens <=
          FACADE_SCHEMA_BUDGETS.perToolInputSchemaApproximateTokens,
      );
    }
  });

  it('compares the full fine-grained baseline against the implemented production facade', async () => {
    const current = await benchmarkArtifact();
    const comparison = current.comparison;
    assert.match(
      comparison.semantics,
      /full fine-grained surface.*canonical implemented intent facade/is,
    );
    assert.equal(
      comparison.toolCount.baseline,
      current.fullFineGrainedBaseline.toolCount,
    );
    assert.equal(
      comparison.toolCount.productionFacade,
      current.productionFacade.surface.toolCount,
    );
    assert.equal(
      comparison.toolsListResultJsonUtf8Bytes.baseline,
      current.fullFineGrainedBaseline.toolsListResultJson.utf8Bytes,
    );
    assert.equal(
      comparison.toolsListResultJsonUtf8Bytes.productionFacade,
      current.productionFacade.surface.toolsListResultJson.utf8Bytes,
    );
    assert.equal(
      comparison.inputSchemaUtf8Bytes.baseline,
      current.fullFineGrainedBaseline.inputSchemas.utf8Bytes,
    );
    assert.equal(
      comparison.inputSchemaUtf8Bytes.productionFacade,
      current.productionFacade.surface.inputSchemas.utf8Bytes,
    );
    assert.ok(comparison.toolCount.reduction > 0);
    assert.ok(comparison.canonicalRoundTrips.reduction >= 0);
    // The facade surface is the production default and must stay compact
    // relative to the fine-grained baseline for advertised tool count.
    assert.ok(
      comparison.toolCount.productionFacade < comparison.toolCount.baseline,
    );
  });

  it('measures the explicit hyperfocused surface and truthful byte/token comparisons', async () => {
    const current = await benchmarkArtifact();
    const hyperfocused = current.hyperfocusedSurface;
    assert.equal(hyperfocused.status, 'implemented_explicit_opt_in');
    assert.equal(hyperfocused.toolSurface, 'hyperfocused');
    assert.deepEqual(hyperfocused.surface.toolNames, ['sap']);
    assert.equal(hyperfocused.surface.toolCount, 1);
    assert.match(hyperfocused.boundary, /explicit hyperfocused mode/i);
    assert.match(hyperfocused.boundary, /not schema guidance/i);
    assert.match(
      hyperfocused.boundary,
      /Destination\/scoped execution is unsupported/i,
    );
    assert.match(hyperfocused.boundary, /not evidence for live SAP behavior/i);

    const fromBaseline = hyperfocused.comparisonToFullFineGrainedBaseline;
    assert.equal(
      fromBaseline.toolCount.baseline,
      current.fullFineGrainedBaseline.toolCount,
    );
    assert.equal(
      fromBaseline.toolsListResultJsonUtf8Bytes.baseline,
      current.fullFineGrainedBaseline.toolsListResultJson.utf8Bytes,
    );
    assert.equal(
      fromBaseline.approximateToolsListTokens.baseline,
      current.fullFineGrainedBaseline.toolsListResultJson.approximateTokens
        .tokens,
    );
    assert.ok(fromBaseline.toolCount.reduction > 0);
    assert.ok(fromBaseline.toolsListResultJsonUtf8Bytes.reduction > 0);
    assert.ok(fromBaseline.inputSchemaUtf8Bytes.reduction > 0);
    assert.ok(fromBaseline.approximateToolsListTokens.reduction > 0);
    assert.match(fromBaseline.semantics, /can reduce round trips relative/u);
    assert.doesNotMatch(fromBaseline.semantics, /Round trips are unchanged/u);

    const fromFacade = hyperfocused.comparisonToProductionFacade;
    assert.equal(
      fromFacade.toolCount.baseline,
      current.productionFacade.surface.toolCount,
    );
    assert.equal(
      fromFacade.toolsListResultJsonUtf8Bytes.baseline,
      current.productionFacade.surface.toolsListResultJson.utf8Bytes,
    );
    assert.ok(fromFacade.toolCount.reduction > 0);
    assert.ok(fromFacade.inputSchemaUtf8Bytes.reduction > 0);
    assert.match(
      fromFacade.approximateToolsListTokens.heuristic,
      /Approximate only/u,
    );
    assert.match(
      fromFacade.semantics,
      /round trips are unchanged relative to the facade/u,
    );
  });

  it('measures surfaces independently of the developer machine MCP_TOOL_SURFACE', async () => {
    const previous = process.env.MCP_TOOL_SURFACE;
    process.env.MCP_TOOL_SURFACE = 'full';
    try {
      const facade = await measureProductionFacadeSurface();
      assert.deepEqual([...facade.toolNames].sort(), [
        'sap_activate',
        'sap_admin',
        'sap_navigate',
        'sap_quality',
        'sap_read',
        'sap_search',
        'sap_transport',
        'sap_write',
      ]);
      const hyperfocused = await measureHyperfocusedSurface();
      assert.deepEqual(hyperfocused.toolNames, ['sap']);
    } finally {
      if (previous === undefined) delete process.env.MCP_TOOL_SURFACE;
      else process.env.MCP_TOOL_SURFACE = previous;
    }
  });

  it('models the complete quality action set in the end-state projection', () => {
    const quality = PROJECTED_FACADE_TOOLS.find(
      (tool) => tool.name === 'sap_quality',
    );
    assert.ok(quality);
    assert.deepEqual(projectedFacadeToolActions(quality), [
      'syntax_check',
      'atc_run',
      'unit_tests',
      'lint',
      'lint_and_fix',
      'list_rules',
    ]);
  });

  it('models administration scope/filter truthfully in the end-state projection', () => {
    const admin = PROJECTED_FACADE_TOOLS.find(
      (tool) => tool.name === 'sap_admin',
    );
    assert.ok(admin);
    assert.deepEqual(projectedFacadeToolActions(admin), [
      'connect',
      'disconnect',
      'system_info',
      'discovery',
      'flp_list_catalogs',
      'flp_list_groups',
      'flp_list_tiles',
      'flp_get_tile',
      'certificates_list_pses',
      'certificates_list',
      'certificates_upload',
      'certificates_delete',
      'rfc',
      'gcts_list_repos',
      'gcts_get_repo',
      'gcts_list_branches',
      'gcts_log',
      'gcts_config_get',
      'gcts_config_list',
      'gcts_config_set',
      'gcts_config_unset',
      'gcts_create_branch',
      'gcts_checkout_branch',
      'gcts_switch_branch',
      'gcts_create_repo',
      'gcts_clone_repo',
      'gcts_delete_repo',
      'gcts_pull',
      'gcts_commit',
      'gcts_push',
      'gcts_delete_branch',
      'gcts',
    ]);
    assert.equal(
      projectedFacadeToolActions(admin).includes('certificates'),
      false,
      'coarse certificates dispatch must not remain in the projection',
    );
    const properties = admin.inputSchema.properties as Record<
      string,
      { enum?: string[]; type?: string; description?: string }
    >;
    assert.deepEqual(properties.scope?.enum, ['session', 'system', 'both']);
    assert.equal(properties.filter?.type, 'string');
    assert.equal(properties.catalogId?.type, 'string');
    assert.equal(properties.tileId?.type, 'string');
    assert.equal(properties.context?.type, 'string');
    assert.equal(properties.applic?.type, 'string');
    assert.equal(properties.functionModule?.type, 'string');
    assert.equal(properties.rid?.type, 'string');
    assert.equal(properties.key?.type, 'string');
    assert.equal(properties.value?.type, 'string');
    assert.equal(properties.name?.type, 'string');
    assert.equal(properties.branch?.type, 'string');
    assert.equal(properties.target?.type, 'string');
    assert.equal(properties.currentBranch?.type, 'string');
    assert.equal(properties.url?.type, 'string');
    assert.equal(properties.vsid?.type, 'string');
    assert.equal(properties.startingFolder?.type, 'string');
    assert.equal(properties.vcsToken?.type, 'string');
    assert.deepEqual(properties.role?.enum, ['SOURCE', 'TARGET']);
    assert.deepEqual(properties.type?.enum, ['GITHUB', 'GIT']);
    assert.equal(properties.localOnly?.type, 'boolean');
    assert.equal(properties.symbolic?.type, 'boolean');
    assert.equal(properties.peeled?.type, 'boolean');
    assert.equal(properties.parameters?.type, 'object');
    assert.match(
      String(properties.pem?.description),
      /implemented typed certificates_upload action only/i,
    );
    assert.match(
      String(properties.value?.description),
      /implemented typed gcts_config_set action only/i,
    );
    assert.match(
      String(properties.value?.description),
      /never copied into write-safety or audit evidence/i,
    );
    assert.match(
      String(properties.vcsToken?.description),
      /never copied into write-safety or audit evidence/i,
    );
    assert.equal(
      properties.operation,
      undefined,
      'generic operation dispatch input must stay out of the optimized projection',
    );
  });

  it('keeps production and optimized projection action sets aligned', async () => {
    const current = await benchmarkArtifact();
    const projectedByTool = new Map(
      PROJECTED_FACADE_TOOLS.map((tool) => [
        tool.name,
        new Set(projectedFacadeToolActions(tool)),
      ]),
    );
    for (const [tool, implemented] of Object.entries(
      current.facadeActionCoverage.implementedActions,
    )) {
      const projected = new Set(projectedByTool.get(tool) ?? []);
      if (tool === 'sap_admin') projected.delete('gcts');
      assert.deepEqual(
        [...implemented].sort(),
        [...projected].sort(),
        `${tool} implemented actions must exactly match the optimized projection after documented intentional exclusions`,
      );
    }
  });

  it('keeps every projected canonical action inside the facade projection', async () => {
    const current = await benchmarkArtifact();
    const actionsByTool = new Map(
      PROJECTED_FACADE_TOOLS.map((tool) => [
        tool.name,
        new Set(projectedFacadeToolActions(tool)),
      ]),
    );

    for (const task of current.canonicalTasks.tasks) {
      for (const step of task.projectedSequence) {
        assert.ok(
          actionsByTool.get(step.tool)?.has(step.action),
          `${task.id} references unmodeled projection ${step.tool}(${step.action})`,
        );
      }
    }
  });

  it('distinguishes equal-length tools/list mutations by digest', () => {
    const base = measureToolList({
      tools: [
        {
          name: 'example_tool',
          description: 'alpha',
          inputSchema: { type: 'object' },
        },
      ],
    });
    const mutated = measureToolList({
      tools: [
        {
          name: 'example_tool',
          description: 'beta!',
          inputSchema: { type: 'object' },
        },
      ],
    });

    assert.equal(
      base.toolsListResultJson.utf8Bytes,
      mutated.toolsListResultJson.utf8Bytes,
    );
    assert.notEqual(
      base.toolsListResultJson.sha256,
      mutated.toolsListResultJson.sha256,
    );
    assert.notEqual(
      renderJsonArtifact(buildArtifact(base, base, {}, base)),
      renderJsonArtifact(buildArtifact(mutated, mutated, {}, mutated)),
    );
  });

  it('matches the committed deterministic JSON and Markdown artifacts exactly', async () => {
    const current = await benchmarkArtifact();
    const { jsonPath, markdownPath } = benchmarkOutputPaths();
    const [actualJson, actualMarkdown] = await Promise.all([
      readFile(jsonPath, 'utf8'),
      readFile(markdownPath, 'utf8'),
    ]);

    assert.equal(actualJson, renderJsonArtifact(current));
    assert.equal(actualMarkdown, renderMarkdownReport(current));
  });

  it('keeps evidence boundaries prominent in the human report', async () => {
    const current = await benchmarkArtifact();
    const report = renderMarkdownReport(current);
    const headlineIndex = report.indexOf('## Headline measurements');
    for (const required of [
      'Evidence boundaries — read before using these numbers',
      'No live SAP system was contacted or validated',
      'Tool-selection error rate is not measured',
      'compact end-state schema-cost target only',
      'canonical default MCP tool surface',
    ]) {
      const index = report.indexOf(required);
      assert.ok(index >= 0, `report missing ${required}`);
      assert.ok(
        index < headlineIndex,
        `${required} must appear before headline measurements`,
      );
    }
    assert.equal(
      report.includes('partial and experimental'),
      false,
      'report must not describe the production facade as partial and experimental',
    );
  });
});
