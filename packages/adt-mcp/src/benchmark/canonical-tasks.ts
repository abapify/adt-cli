/**
 * Canonical scripted agent tasks used by the MCP ergonomics benchmark.
 *
 * These are deterministic minimum correct sequences for a scripted caller that
 * already knows the task inputs. They are not a model of LLM tool-selection
 * success, retries, or exploratory conversation length.
 */

export interface BenchmarkEvidence {
  kind: 'implementation' | 'integration-test' | 'documentation';
  path: string;
  note: string;
}

export interface CurrentToolStep {
  tool: string;
  purpose: string;
  evidence: readonly BenchmarkEvidence[];
}

export interface ProjectedToolStep {
  tool: string;
  action: string;
  purpose: string;
}

export interface CanonicalAgentTask {
  id: string;
  title: string;
  category:
    | 'read'
    | 'search'
    | 'write'
    | 'activation'
    | 'quality'
    | 'transport'
    | 'object-creation'
    | 'checkin'
    | 'navigation';
  goal: string;
  baselineAssumptions: readonly string[];
  currentSequence: readonly CurrentToolStep[];
  projectedSequence: readonly ProjectedToolStep[];
  projectionRationale: string;
}

const implementation = (fileName: string, note: string): BenchmarkEvidence => ({
  kind: 'implementation',
  path: `packages/adt-mcp/src/lib/tools/${fileName}`,
  note,
});

const documentation = (path: string, note: string): BenchmarkEvidence => ({
  kind: 'documentation',
  path,
  note,
});

const integrationEvidence: BenchmarkEvidence = {
  kind: 'integration-test',
  path: 'packages/adt-mcp/tests/integration.test.ts',
  note: 'In-process mock/fixture integration coverage; not live SAP evidence.',
};

interface CurrentStepOptions {
  additionalEvidence?: readonly BenchmarkEvidence[];
  integration?: boolean;
}

const currentStep = (
  tool: string,
  purpose: string,
  implementationFileName: string,
  implementationNote: string,
  options: CurrentStepOptions = {},
): CurrentToolStep => ({
  tool,
  purpose,
  evidence: [
    implementation(implementationFileName, implementationNote),
    ...(options.additionalEvidence ?? []),
    ...(options.integration === false ? [] : [integrationEvidence]),
  ],
});

const projectedStep = (
  tool: string,
  action: string,
  purpose: string,
): ProjectedToolStep => ({ tool, action, purpose });

const canonicalTask = (
  id: string,
  title: string,
  category: CanonicalAgentTask['category'],
  goal: string,
  baselineAssumptions: readonly string[],
  currentSequence: readonly CurrentToolStep[],
  projectedSequence: readonly ProjectedToolStep[],
  projectionRationale: string,
): CanonicalAgentTask => ({
  id,
  title,
  category,
  goal,
  baselineAssumptions,
  currentSequence,
  projectedSequence,
  projectionRationale,
});

export const CANONICAL_AGENT_TASKS: readonly CanonicalAgentTask[] = [
  canonicalTask(
    'read-object-source',
    'Read source for a known object',
    'read',
    'Read the active main source of a known PROG, CLAS, or INTF object.',
    [
      'The object name and object type are already known.',
      'No exploratory search, retry, or oversized-source recovery is needed.',
    ],
    [
      currentStep(
        'get_source',
        'Fetch active source with objectType used for direct URI resolution.',
        'get-source.ts',
        'Tool input accepts objectName/objectType and delegates source retrieval.',
      ),
    ],
    [
      projectedStep(
        'sap_read',
        'source',
        'Read the same source through the read intent.',
      ),
    ],
    'This is already a single-intent read; the projection does not reduce round trips.',
  ),
  canonicalTask(
    'search-and-read-object',
    'Search for an object and read its source',
    'search',
    'Find an object by query, select the exact match, then read its source.',
    [
      'The first search result set contains one exact match.',
      'The caller does not need additional disambiguation.',
    ],
    [
      currentStep(
        'search_objects',
        'Search repository objects and choose the exact object reference.',
        'search-objects.ts',
        'Tool performs quickSearch and returns object references.',
      ),
      currentStep(
        'get_source',
        'Read the selected object source.',
        'get-source.ts',
        'Tool reads source after object resolution.',
      ),
    ],
    [
      projectedStep(
        'sap_search',
        'objects',
        'Find and select the exact object.',
      ),
      projectedStep('sap_read', 'source', 'Read the selected object source.'),
    ],
    'Search and read remain separate intent surfaces, so the honest projection keeps two round trips.',
  ),
  canonicalTask(
    'inspect-object-structure',
    'Inspect object structure',
    'read',
    'Inspect includes, methods, attributes, and subcomponents of a known object.',
    [
      'The object name and object type are already known.',
      'The active version is sufficient.',
    ],
    [
      currentStep(
        'get_object_structure',
        'Fetch the object explorer tree for the object.',
        'get-object-structure.ts',
        'Tool dispatches to typed objectstructure endpoints or generic fallback.',
        { integration: false },
      ),
    ],
    [
      projectedStep(
        'sap_read',
        'object_structure',
        'Read the same structural tree through the read intent.',
      ),
    ],
    'The current surface already exposes this as one read operation.',
  ),
  canonicalTask(
    'modify-source-safely',
    'Modify source with a lint and syntax gate',
    'write',
    'Read current source, write a lint-gated replacement under the ADT lock protocol, then syntax-check the inactive draft.',
    [
      'The object exists and the caller has a transport when required.',
      'The write succeeds on the first attempt and no lock conflict occurs.',
      'update_source is used in its full-source mode with lintBeforeWrite enabled.',
    ],
    [
      currentStep(
        'get_source',
        'Read current source before constructing a correct replacement.',
        'get-source.ts',
        'Tool reads active or inactive source before editing.',
      ),
      currentStep(
        'update_source',
        'Write replacement source; implementation acquires and releases the ADT lock internally.',
        'update-source.ts',
        'Tool implementation wraps the write in lock/PUT/unlock and supports lintBeforeWrite.',
        {
          additionalEvidence: [
            documentation(
              'packages/adt-mcp/AGENTS.md',
              'Package guide documents the lock protocol and unlock-on-failure invariant.',
            ),
          ],
        },
      ),
      currentStep(
        'check_syntax',
        'Run syntax check on the resulting draft before activation.',
        'check-syntax.ts',
        'Tool posts a typed checkObjectList and returns structured messages.',
      ),
    ],
    [
      projectedStep(
        'sap_read',
        'source',
        'Read current source before editing.',
      ),
      projectedStep(
        'sap_write',
        'update_source',
        'Perform the lint-gated locked source write.',
      ),
      projectedStep('sap_quality', 'syntax_check', 'Check the inactive draft.'),
    ],
    'Safety still requires separate read, write, and verification decisions; internal SAP lock/HTTP calls are not MCP round trips in either shape.',
  ),
  canonicalTask(
    'verify-and-activate-object',
    'Verify and activate an object',
    'activation',
    'Run a syntax check and activate the object only when the scripted check gate passes.',
    [
      'The object exists and has no syntax errors.',
      'The caller already knows the object name and type.',
    ],
    [
      currentStep(
        'check_syntax',
        'Run the pre-activation syntax gate.',
        'check-syntax.ts',
        'Tool returns hasErrors/hasWarnings plus structured check reports.',
      ),
      currentStep(
        'activate_object',
        'Activate the checked object.',
        'activate-object.ts',
        'Tool resolves object references and posts typed activation request.',
      ),
    ],
    [
      projectedStep(
        'sap_quality',
        'syntax_check',
        'Run the same pre-activation quality gate.',
      ),
      projectedStep(
        'sap_activate',
        'object',
        'Activate after the quality gate passes.',
      ),
    ],
    'Activation remains an explicit separate intent for write-safety reasons even in a facade.',
  ),
  canonicalTask(
    'run-atc-quality',
    'Run ATC for an object scope',
    'quality',
    'Run ABAP Test Cockpit checks for one or more known objects and inspect findings.',
    [
      'The target objects are known.',
      'The ATC variant and scope are valid for the scripted system configuration.',
    ],
    [
      currentStep(
        'atc_run',
        'Execute ATC for the object scope and return normalized findings.',
        'atc-run.ts',
        'Tool accepts a canonical object/package/transport scope and enriches findings.',
      ),
    ],
    [
      projectedStep(
        'sap_quality',
        'atc_run',
        'Execute the same ATC quality intent.',
      ),
    ],
    'ATC is already intent-shaped as a single operation; facade value is catalog consolidation rather than round-trip reduction.',
  ),
  canonicalTask(
    'run-aunit-quality',
    'Run ABAP Unit tests',
    'quality',
    'Run AUnit tests for a known object or package and inspect the normalized test result.',
    [
      'The test target is known.',
      'No separate test-class discovery step is required.',
    ],
    [
      currentStep(
        'run_unit_tests',
        'Execute AUnit and return normalized results.',
        'run-unit-tests.ts',
        'Tool builds the AUnit run configuration and normalizes results.',
      ),
    ],
    [
      projectedStep(
        'sap_quality',
        'unit_tests',
        'Execute the same AUnit quality intent.',
      ),
    ],
    'AUnit execution is already one intent-level call; consolidation does not change this scripted count.',
  ),
  canonicalTask(
    'inspect-current-transport',
    'Find and inspect a modifiable transport',
    'transport',
    'Find the current user’s modifiable workbench transport, inspect its header, and list its objects.',
    [
      'The first matching modifiable workbench transport is the intended request.',
      'No pagination or additional transport filtering is required.',
    ],
    [
      currentStep(
        'cts_search_transports',
        'Search transports filtered by owner, function, and modifiable status.',
        'cts-search-transports.ts',
        'Tool exposes user, trfunction, status, and maxResults filters.',
      ),
      currentStep(
        'cts_get_transport',
        'Fetch header/details for the selected transport.',
        'cts-get-transport.ts',
        'Tool reads one transport request by number.',
      ),
      currentStep(
        'cts_transport_objects',
        'List objects contained in the selected transport.',
        'cts-transport-objects.ts',
        'Tool lists and filters transport objects.',
        { integration: false },
      ),
    ],
    [
      projectedStep(
        'sap_transport',
        'inspect_current',
        'Resolve the current transport and return header plus objects in one composite inspection intent.',
      ),
    ],
    'Projection assumes the transport intent can compose search, header, and object listing for this common inspection workflow. That composite behavior is not implemented.',
  ),
  canonicalTask(
    'create-transport-and-task',
    'Create a transport request and task',
    'transport',
    'Create a workbench transport request and then create a modifiable task for the owner.',
    [
      'The owner is known and allowed to own the task.',
      'Transport creation succeeds and returns the parent request number.',
    ],
    [
      currentStep(
        'cts_create_transport',
        'Create the parent transport request.',
        'cts-create-transport.ts',
        'Tool posts the typed transport create request and extracts the transport number.',
      ),
      currentStep(
        'cts_create_task',
        'Create and verify the owner task below the new request.',
        'cts-create-task.ts',
        'Tool delegates task creation and verification to the shared lifecycle service.',
        { integration: false },
      ),
    ],
    [
      projectedStep(
        'sap_transport',
        'create_request_with_task',
        'Create the request and initial owner task as one explicit transport-management intent.',
      ),
    ],
    'Projection assumes the facade accepts a nested initial task specification. Keeping activation/transport side effects explicit still permits this single transport intent.',
  ),
  canonicalTask(
    'create-object-with-source',
    'Create an object with initial source and activate it',
    'object-creation',
    'Create a new object, write initial source, and activate it.',
    [
      'The package and transport inputs are known when required.',
      'The object type is supported by create_object.',
      'No syntax-check remediation loop is required.',
    ],
    [
      currentStep(
        'create_object',
        'Create the empty object shell/metadata.',
        'create-object.ts',
        'Tool supports object creation through typed CRUD contracts.',
      ),
      currentStep(
        'update_source',
        'Write the initial source under the lock protocol.',
        'update-source.ts',
        'Tool acquires a lock, writes source, and releases the lock.',
      ),
      currentStep(
        'activate_object',
        'Activate the newly written object.',
        'activate-object.ts',
        'Tool posts typed activation object references.',
      ),
    ],
    [
      projectedStep(
        'sap_write',
        'create_object_with_source',
        'Create the object shell and initial source as one repository-write intent.',
      ),
      projectedStep(
        'sap_activate',
        'object',
        'Explicitly activate the new object.',
      ),
    ],
    'Projection assumes creation metadata and initial source can be one write intent while activation remains separate for safety.',
  ),
  canonicalTask(
    'checkin-local-directory',
    'Dry-run then apply a local checkin',
    'checkin',
    'Build a dry-run checkin plan for a local serialized directory, inspect it, then apply the same checkin.',
    [
      'The local directory and format are already available to the MCP server process.',
      'The dry-run plan is acceptable and the scripted caller intentionally repeats the call with dryRun=false.',
    ],
    [
      currentStep(
        'checkin',
        'Run with dryRun=true to build the plan without modifying SAP.',
        'checkin.ts',
        'Tool exposes dryRun and delegates to the shared CheckinService.',
        { integration: false },
      ),
      currentStep(
        'checkin',
        'Run the accepted plan with dryRun=false.',
        'checkin.ts',
        'The same tool applies the plan when dryRun is false.',
        { integration: false },
      ),
    ],
    [
      projectedStep('sap_write', 'checkin_dry_run', 'Build the dry-run plan.'),
      projectedStep('sap_write', 'checkin_apply', 'Apply the reviewed plan.'),
    ],
    'The safe two-phase dry-run/apply boundary intentionally remains two MCP round trips.',
  ),
  canonicalTask(
    'resolve-definition',
    'Resolve a symbol definition',
    'navigation',
    'Resolve an ABAP symbol or object name to its ADT object URI.',
    [
      'The symbol can be resolved through the current quick-search-backed implementation.',
      'Nested symbol navigation limitations in the current implementation are acceptable for this canonical task.',
    ],
    [
      currentStep(
        'find_definition',
        'Resolve the symbol/object to an ADT URI.',
        'find-definition.ts',
        'Tool documents the current quick-search fallback and nested-symbol limitation.',
      ),
    ],
    [
      projectedStep(
        'sap_navigate',
        'definition',
        'Resolve the same definition navigation intent.',
      ),
    ],
    'This is already one navigation call; the facade consolidates the name but does not reduce the count.',
  ),
  canonicalTask(
    'analyze-object-impact',
    'Analyze object impact',
    'navigation',
    'Collect where-used references and upward callers for a known object before changing it.',
    [
      'The object can be resolved directly.',
      'A first-level where-used result and first-level caller hierarchy are sufficient for the scripted impact pass.',
    ],
    [
      currentStep(
        'find_references',
        'Collect where-used references through the two-step usageReferences protocol.',
        'find-references.ts',
        'Tool delegates to the shared typed usageReferences service.',
      ),
      currentStep(
        'get_callers_of',
        'Collect upward call hierarchy entries.',
        'call-hierarchy.ts',
        'Tool exposes callers and callees hierarchy endpoints.',
      ),
    ],
    [
      projectedStep(
        'sap_navigate',
        'impact',
        'Return a composite impact view containing references and callers.',
      ),
    ],
    'Projection assumes a composite impact intent. It is plausible but unimplemented; separate reference and caller calls remain the fallback shape.',
  ),
  canonicalTask(
    'inspect-package-contents',
    'Inspect package contents and statistics',
    'read',
    'Read package metadata, list package objects, and collect package statistics for a package overview.',
    [
      'The package exists and its objects fit within configured result limits.',
      'The package metadata, object list, and stats are all required for the overview.',
    ],
    [
      currentStep(
        'get_package',
        'Read package metadata.',
        'get-package.ts',
        'Tool reads package details.',
        { integration: false },
      ),
      currentStep(
        'list_package_objects',
        'List objects contained in the package.',
        'list-package-objects.ts',
        'Tool performs package-filtered quickSearch.',
      ),
      currentStep(
        'stat_package',
        'Collect package-level statistics.',
        'stat-package.ts',
        'Tool computes or retrieves package statistics.',
        { integration: false },
      ),
    ],
    [
      projectedStep(
        'sap_read',
        'package_overview',
        'Return package metadata, objects, and statistics as one composite read.',
      ),
    ],
    'Projection assumes a composite package-overview read. A narrower facade could keep these as separate reads, so this is explicitly an upper-bound round-trip saving.',
  ),
];
