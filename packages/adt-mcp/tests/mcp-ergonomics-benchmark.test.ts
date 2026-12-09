import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, it } from 'vitest';
import {
  buildArtifact,
  generateBenchmarkArtifact,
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
  it('defines 10-15 canonical tasks with complete current-surface coverage', async () => {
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

  it('measures the implemented partial facade while keeping the full facade projection-only', async () => {
    const current = await benchmarkArtifact();
    assert.equal(
      current.implementedPartialFacade.status,
      'implemented_partial_experimental',
    );
    assert.deepEqual(
      [...current.implementedPartialFacade.surface.toolNames].sort(),
      [
        'sap_activate',
        'sap_admin',
        'sap_navigate',
        'sap_quality',
        'sap_read',
        'sap_search',
        'sap_transport',
        'sap_write',
      ],
    );
    assert.deepEqual(current.implementedPartialFacade.implementedTools, [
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
      current.projectedFacade.status,
      'projection_only_as_complete_facade',
    );
    const defaultNames = new Set(current.currentSurface.toolNames);
    for (const projected of PROJECTED_FACADE_TOOLS) {
      assert.equal(
        defaultNames.has(projected.name),
        false,
        `${projected.name} unexpectedly exists in the default production surface`,
      );
    }
    assert.equal(
      current.implementedPartialFacade.surface.toolNames.includes('sap_admin'),
      true,
      'sap_admin partial slice must be implemented in facade mode',
    );
    assert.match(
      current.evidenceBoundaries.implementedFacade,
      /partial and experimental/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /projection data only/i,
    );
    assert.match(
      current.evidenceBoundaries.implementedFacade,
      /safe-execute atc_run/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /quality lint_and_fix and list_rules are implemented local lint helper actions/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /sap_admin is implemented as the partial connect\/disconnect\/system_info\/discovery plus typed FLP-read, STRUST-read, and typed STRUST certificate-mutation slice/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /coarse gcts remains projection-only and unlisted mutating gCTS operations fail closed/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /implemented rfc action is an exact typed alias/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /canonical CLI adt rfc and gCTS commands already exist; this slice creates no CLI command/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /CLI has no direct repo get command/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /gcts_config_get, gcts_config_list, gcts_config_set, and gcts_config_unset are exact typed aliases over fine-grained gcts_config get\/list\/set\/unset behavior/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /gcts_create_branch, gcts_checkout_branch, and gcts_switch_branch are exact typed aliases over the fine-grained branch mutation tools through shared operations/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, and gcts_push are exact typed aliases over the fine-grained repository mutation tools through shared operations/i,
    );
    assert.match(
      current.evidenceBoundaries.implementedFacade,
      /typed transport-mutation-gated gCTS branch mutation actions gcts_create_branch, gcts_checkout_branch, and gcts_switch_branch/i,
    );
    assert.match(
      current.evidenceBoundaries.implementedFacade,
      /typed transport-mutation-gated gCTS repository mutation actions gcts_create_repo, gcts_clone_repo, and gcts_pull/i,
    );
    assert.match(
      current.evidenceBoundaries.implementedFacade,
      /destructive-delete-gated gcts_delete_repo and gcts_delete_branch actions and the external-side-effects-gated gcts_commit and gcts_push actions/i,
    );
    assert.match(
      current.evidenceBoundaries.projection,
      /coarse gcts remains projection-only and unlisted mutating gCTS operations fail closed/i,
    );
    assert.doesNotMatch(
      current.evidenceBoundaries.projection,
      /lint_and_fix and list_rules remain projection-only/i,
    );
    assert.match(
      current.evidenceBoundaries.implementedFacade,
      /sap_activate implements only the mutating write-gated object\/objects\/package activation slice/i,
    );
    assert.match(
      current.implementedPartialFacade.boundary,
      /quality implements syntax_check, local-only lint, local-only lint_and_fix, local-only list_rules, safe-execute unit_tests, and safe-execute atc_run/i,
    );
    assert.doesNotMatch(
      current.implementedPartialFacade.boundary,
      /lint_and_fix and list_rules remain projection-only/i,
    );
    assert.match(
      current.implementedPartialFacade.boundary,
      /Activation implements only object\/objects\/package, mutates SAP repository state, and requires explicit write and activation policy enablement/i,
    );
    assert.match(
      current.implementedPartialFacade.boundary,
      /write implements only the create_object_with_source composite plus update_source\/edit_method, write-gated destructive delete_object, write-gated clone_object, and checkin_dry_run\/checkin_apply/i,
    );
    assert.match(
      current.implementedPartialFacade.boundary,
      /transport implements the read-only inspect_current\/list\/inspect\/objects\/metadata inspection slice plus write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete/i,
    );
    assert.match(
      current.implementedPartialFacade.boundary,
      /other task-management actions remain projection-only/i,
    );
    assert.match(
      current.implementedPartialFacade.boundary,
      /sap_admin implements connect\/disconnect\/session lifecycle control plus read-only system_info\/discovery, typed flp_list_catalogs\/flp_list_groups\/flp_list_tiles\/flp_get_tile and certificates_list_pses\/certificates_list reads, and write\/destructive-delete-gated certificates_upload\/certificates_delete mutations, and external-side-effects-gated rfc invocation plus typed read-only gcts_list_repos\/gcts_get_repo\/gcts_list_branches\/gcts_log\/gcts_config_get\/gcts_config_list actions and typed write-gated gcts_config_set\/gcts_config_unset mutations and typed transport-mutation-gated gcts_create_branch\/gcts_checkout_branch\/gcts_switch_branch mutations/i,
    );
    assert.match(
      current.evidenceBoundaries.implementedFacade,
      /sap_write implements only the mutating write-gated create_object_with_source composite slice plus the update_source\/edit_method source-write slice, the destructive-delete-gated delete_object slice, the write-gated clone_object slice, and the write-gated checkin_dry_run\/checkin_apply local-checkin slice/i,
    );
    assert.doesNotMatch(
      current.evidenceBoundaries.projection,
      /sap_navigate[^\n]*not registered or implemented/i,
    );
    assert.match(
      current.evidenceBoundaries.toolSelectionErrorRate,
      /not measured/i,
    );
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
    assert.match(
      String(properties.operation?.description),
      /not implemented by the partial production facade/i,
    );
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
      renderJsonArtifact(buildArtifact(base, base)),
      renderJsonArtifact(buildArtifact(mutated, mutated)),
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
      'benchmark projection data only',
      'partial and experimental',
    ]) {
      const index = report.indexOf(required);
      assert.ok(index >= 0, `report missing ${required}`);
      assert.ok(
        index < headlineIndex,
        `${required} must appear before headline measurements`,
      );
    }
  });
});
