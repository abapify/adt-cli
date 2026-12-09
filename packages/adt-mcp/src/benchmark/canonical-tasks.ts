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

const integrationEvidence: BenchmarkEvidence = {
  kind: 'integration-test',
  path: 'packages/adt-mcp/tests/integration.test.ts',
  note: 'In-process mock/fixture integration coverage; not live SAP evidence.',
};

export const CANONICAL_AGENT_TASKS: readonly CanonicalAgentTask[] = [
  {
    id: 'read-object-source',
    title: 'Read source for a known object',
    category: 'read',
    goal: 'Read the active main source of a known PROG, CLAS, or INTF object.',
    baselineAssumptions: [
      'The object name and object type are already known.',
      'No exploratory search, retry, or oversized-source recovery is needed.',
    ],
    currentSequence: [
      {
        tool: 'get_source',
        purpose:
          'Fetch active source with objectType used for direct URI resolution.',
        evidence: [
          implementation(
            'get-source.ts',
            'Tool input accepts objectName/objectType and delegates source retrieval.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_read',
        action: 'source',
        purpose: 'Read the same source through the read intent.',
      },
    ],
    projectionRationale:
      'This is already a single-intent read; the projection does not reduce round trips.',
  },
  {
    id: 'search-and-read-object',
    title: 'Search for an object and read its source',
    category: 'search',
    goal: 'Find an object by query, select the exact match, then read its source.',
    baselineAssumptions: [
      'The first search result set contains one exact match.',
      'The caller does not need additional disambiguation.',
    ],
    currentSequence: [
      {
        tool: 'search_objects',
        purpose:
          'Search repository objects and choose the exact object reference.',
        evidence: [
          implementation(
            'search-objects.ts',
            'Tool performs quickSearch and returns object references.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'get_source',
        purpose: 'Read the selected object source.',
        evidence: [
          implementation(
            'get-source.ts',
            'Tool reads source after object resolution.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_search',
        action: 'objects',
        purpose: 'Find and select the exact object.',
      },
      {
        tool: 'sap_read',
        action: 'source',
        purpose: 'Read the selected object source.',
      },
    ],
    projectionRationale:
      'Search and read remain separate intent surfaces, so the honest projection keeps two round trips.',
  },
  {
    id: 'inspect-object-structure',
    title: 'Inspect object structure',
    category: 'read',
    goal: 'Inspect includes, methods, attributes, and subcomponents of a known object.',
    baselineAssumptions: [
      'The object name and object type are already known.',
      'The active version is sufficient.',
    ],
    currentSequence: [
      {
        tool: 'get_object_structure',
        purpose: 'Fetch the object explorer tree for the object.',
        evidence: [
          implementation(
            'get-object-structure.ts',
            'Tool dispatches to typed objectstructure endpoints or generic fallback.',
          ),
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_read',
        action: 'object_structure',
        purpose: 'Read the same structural tree through the read intent.',
      },
    ],
    projectionRationale:
      'The current surface already exposes this as one read operation.',
  },
  {
    id: 'modify-source-safely',
    title: 'Modify source with a lint and syntax gate',
    category: 'write',
    goal: 'Read current source, write a lint-gated replacement under the ADT lock protocol, then syntax-check the inactive draft.',
    baselineAssumptions: [
      'The object exists and the caller has a transport when required.',
      'The write succeeds on the first attempt and no lock conflict occurs.',
      'update_source is used in its full-source mode with lintBeforeWrite enabled.',
    ],
    currentSequence: [
      {
        tool: 'get_source',
        purpose:
          'Read current source before constructing a correct replacement.',
        evidence: [
          implementation(
            'get-source.ts',
            'Tool reads active or inactive source before editing.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'update_source',
        purpose:
          'Write replacement source; implementation acquires and releases the ADT lock internally.',
        evidence: [
          implementation(
            'update-source.ts',
            'Tool implementation wraps the write in lock/PUT/unlock and supports lintBeforeWrite.',
          ),
          {
            kind: 'documentation',
            path: 'packages/adt-mcp/AGENTS.md',
            note: 'Package guide documents the lock protocol and unlock-on-failure invariant.',
          },
          integrationEvidence,
        ],
      },
      {
        tool: 'check_syntax',
        purpose: 'Run syntax check on the resulting draft before activation.',
        evidence: [
          implementation(
            'check-syntax.ts',
            'Tool posts a typed checkObjectList and returns structured messages.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_read',
        action: 'source',
        purpose: 'Read current source before editing.',
      },
      {
        tool: 'sap_write',
        action: 'update_source',
        purpose: 'Perform the lint-gated locked source write.',
      },
      {
        tool: 'sap_quality',
        action: 'syntax_check',
        purpose: 'Check the inactive draft.',
      },
    ],
    projectionRationale:
      'Safety still requires separate read, write, and verification decisions; internal SAP lock/HTTP calls are not MCP round trips in either shape.',
  },
  {
    id: 'verify-and-activate-object',
    title: 'Verify and activate an object',
    category: 'activation',
    goal: 'Run a syntax check and activate the object only when the scripted check gate passes.',
    baselineAssumptions: [
      'The object exists and has no syntax errors.',
      'The caller already knows the object name and type.',
    ],
    currentSequence: [
      {
        tool: 'check_syntax',
        purpose: 'Run the pre-activation syntax gate.',
        evidence: [
          implementation(
            'check-syntax.ts',
            'Tool returns hasErrors/hasWarnings plus structured check reports.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'activate_object',
        purpose: 'Activate the checked object.',
        evidence: [
          implementation(
            'activate-object.ts',
            'Tool resolves object references and posts typed activation request.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_quality',
        action: 'syntax_check',
        purpose: 'Run the same pre-activation quality gate.',
      },
      {
        tool: 'sap_activate',
        action: 'object',
        purpose: 'Activate after the quality gate passes.',
      },
    ],
    projectionRationale:
      'Activation remains an explicit separate intent for write-safety reasons even in a facade.',
  },
  {
    id: 'run-atc-quality',
    title: 'Run ATC for an object scope',
    category: 'quality',
    goal: 'Run ABAP Test Cockpit checks for one or more known objects and inspect findings.',
    baselineAssumptions: [
      'The target objects are known.',
      'The ATC variant and scope are valid for the scripted system configuration.',
    ],
    currentSequence: [
      {
        tool: 'atc_run',
        purpose:
          'Execute ATC for the object scope and return normalized findings.',
        evidence: [
          implementation(
            'atc-run.ts',
            'Tool accepts a canonical object/package/transport scope and enriches findings.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_quality',
        action: 'atc_run',
        purpose: 'Execute the same ATC quality intent.',
      },
    ],
    projectionRationale:
      'ATC is already intent-shaped as a single operation; facade value is catalog consolidation rather than round-trip reduction.',
  },
  {
    id: 'run-aunit-quality',
    title: 'Run ABAP Unit tests',
    category: 'quality',
    goal: 'Run AUnit tests for a known object or package and inspect the normalized test result.',
    baselineAssumptions: [
      'The test target is known.',
      'No separate test-class discovery step is required.',
    ],
    currentSequence: [
      {
        tool: 'run_unit_tests',
        purpose: 'Execute AUnit and return normalized results.',
        evidence: [
          implementation(
            'run-unit-tests.ts',
            'Tool builds the AUnit run configuration and normalizes results.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_quality',
        action: 'unit_tests',
        purpose: 'Execute the same AUnit quality intent.',
      },
    ],
    projectionRationale:
      'AUnit execution is already one intent-level call; consolidation does not change this scripted count.',
  },
  {
    id: 'inspect-current-transport',
    title: 'Find and inspect a modifiable transport',
    category: 'transport',
    goal: 'Find the current user’s modifiable workbench transport, inspect its header, and list its objects.',
    baselineAssumptions: [
      'The first matching modifiable workbench transport is the intended request.',
      'No pagination or additional transport filtering is required.',
    ],
    currentSequence: [
      {
        tool: 'cts_search_transports',
        purpose:
          'Search transports filtered by owner, function, and modifiable status.',
        evidence: [
          implementation(
            'cts-search-transports.ts',
            'Tool exposes user, trfunction, status, and maxResults filters.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'cts_get_transport',
        purpose: 'Fetch header/details for the selected transport.',
        evidence: [
          implementation(
            'cts-get-transport.ts',
            'Tool reads one transport request by number.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'cts_transport_objects',
        purpose: 'List objects contained in the selected transport.',
        evidence: [
          implementation(
            'cts-transport-objects.ts',
            'Tool lists and filters transport objects.',
          ),
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_transport',
        action: 'inspect_current',
        purpose:
          'Resolve the current transport and return header plus objects in one composite inspection intent.',
      },
    ],
    projectionRationale:
      'The composite behavior is implemented in the canonical production facade. The optimized projection retains it as part of the complete end-state transport intent; write-gated create_task, composite create_request_with_task, release, reassign, update, and destructive delete are implemented production actions, while broader task-management actions outside the modeled intent surface remain unimplemented and fail closed.',
  },
  {
    id: 'create-transport-and-task',
    title: 'Create a transport request and task',
    category: 'transport',
    goal: 'Create a workbench transport request and then create a modifiable task for the owner.',
    baselineAssumptions: [
      'The owner is known and allowed to own the task.',
      'Transport creation succeeds and returns the parent request number.',
    ],
    currentSequence: [
      {
        tool: 'cts_create_transport',
        purpose: 'Create the parent transport request.',
        evidence: [
          implementation(
            'cts-create-transport.ts',
            'Tool posts the typed transport create request and extracts the transport number.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'cts_create_task',
        purpose: 'Create and verify the owner task below the new request.',
        evidence: [
          implementation(
            'cts-create-task.ts',
            'Tool delegates task creation and verification to the shared lifecycle service.',
          ),
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_transport',
        action: 'create_request_with_task',
        purpose:
          'Create the request and initial owner task as one explicit transport-management intent.',
      },
    ],
    projectionRationale:
      "The composite behavior is implemented in the canonical production facade through ADK's typed initial nested task path. The optimized projection retains it as part of the complete end-state transport intent; release, reassign, update, and destructive delete are implemented production facade actions.",
  },
  {
    id: 'create-object-with-source',
    title: 'Create an object with initial source and activate it',
    category: 'object-creation',
    goal: 'Create a new object, write initial source, and activate it.',
    baselineAssumptions: [
      'The package and transport inputs are known when required.',
      'The object type is supported by create_object.',
      'No syntax-check remediation loop is required.',
    ],
    currentSequence: [
      {
        tool: 'create_object',
        purpose: 'Create the empty object shell/metadata.',
        evidence: [
          implementation(
            'create-object.ts',
            'Tool supports object creation through typed CRUD contracts.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'update_source',
        purpose: 'Write the initial source under the lock protocol.',
        evidence: [
          implementation(
            'update-source.ts',
            'Tool acquires a lock, writes source, and releases the lock.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'activate_object',
        purpose: 'Activate the newly written object.',
        evidence: [
          implementation(
            'activate-object.ts',
            'Tool posts typed activation object references.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_write',
        action: 'create_object_with_source',
        purpose:
          'Create the object shell and initial source as one repository-write intent.',
      },
      {
        tool: 'sap_activate',
        action: 'object',
        purpose: 'Explicitly activate the new object.',
      },
    ],
    projectionRationale:
      'The composite behavior is implemented in the canonical production facade as create_object_with_source: shell creation and the initial full-source write execute as one write intent through the exact shared creation and source-write behavior, without activation and without rollback of the shell on write failure. Activation intentionally remains a separate explicit sap_activate step, so the optimized projection retains it as part of the complete end-state object-creation intent; destructive delete_object and clone_object are implemented production facade actions.',
  },
  {
    id: 'checkin-local-directory',
    title: 'Dry-run then apply a local checkin',
    category: 'checkin',
    goal: 'Build a dry-run checkin plan for a local serialized directory, inspect it, then apply the same checkin.',
    baselineAssumptions: [
      'The local directory and format are already available to the MCP server process.',
      'The dry-run plan is acceptable and the scripted caller intentionally repeats the call with dryRun=false.',
    ],
    currentSequence: [
      {
        tool: 'checkin',
        purpose:
          'Run with dryRun=true to build the plan without modifying SAP.',
        evidence: [
          implementation(
            'checkin-operations.ts',
            'Shared operation exposes dryRun and delegates to the shared CheckinService.',
          ),
        ],
      },
      {
        tool: 'checkin',
        purpose: 'Run the accepted plan with dryRun=false.',
        evidence: [
          implementation(
            'checkin-operations.ts',
            'The same shared operation applies the plan when dryRun is false.',
          ),
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_write',
        action: 'checkin_dry_run',
        purpose: 'Build the dry-run plan.',
      },
      {
        tool: 'sap_write',
        action: 'checkin_apply',
        purpose: 'Apply the reviewed plan.',
      },
    ],
    projectionRationale:
      'The safe two-phase dry-run/apply boundary intentionally remains two MCP round trips. Both checkin facade actions are implemented in the canonical production facade; destructive delete_object and clone_object are implemented as well.',
  },
  {
    id: 'resolve-definition',
    title: 'Resolve a symbol definition',
    category: 'navigation',
    goal: 'Resolve an ABAP symbol or object name to its ADT object URI.',
    baselineAssumptions: [
      'The symbol can be resolved through the current quick-search-backed implementation.',
      'Nested symbol navigation limitations in the current implementation are acceptable for this canonical task.',
    ],
    currentSequence: [
      {
        tool: 'find_definition',
        purpose: 'Resolve the symbol/object to an ADT URI.',
        evidence: [
          implementation(
            'find-definition.ts',
            'Tool documents the current quick-search fallback and nested-symbol limitation.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_navigate',
        action: 'definition',
        purpose: 'Resolve the same definition navigation intent.',
      },
    ],
    projectionRationale:
      'This is already one navigation call; the facade consolidates the name but does not reduce the count.',
  },
  {
    id: 'analyze-object-impact',
    title: 'Analyze object impact',
    category: 'navigation',
    goal: 'Collect where-used references and upward callers for a known object before changing it.',
    baselineAssumptions: [
      'The object can be resolved directly.',
      'A first-level where-used result and first-level caller hierarchy are sufficient for the scripted impact pass.',
    ],
    currentSequence: [
      {
        tool: 'find_references',
        purpose:
          'Collect where-used references through the two-step usageReferences protocol.',
        evidence: [
          implementation(
            'find-references.ts',
            'Tool delegates to the shared typed usageReferences service.',
          ),
          integrationEvidence,
        ],
      },
      {
        tool: 'get_callers_of',
        purpose: 'Collect upward call hierarchy entries.',
        evidence: [
          implementation(
            'call-hierarchy.ts',
            'Tool exposes callers and callees hierarchy endpoints.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_navigate',
        action: 'impact',
        purpose:
          'Return a composite impact view containing references and callers.',
      },
    ],
    projectionRationale:
      'End-state projection matches the implemented deterministic client-side references+callers composite. It is bounded direct evidence only, not a SAP-native endpoint or complete transitive impact analysis.',
  },
  {
    id: 'inspect-package-contents',
    title: 'Inspect package contents and object count',
    category: 'read',
    goal: 'Read package metadata, list package objects, and collect the object count for a package overview.',
    baselineAssumptions: [
      'The package exists and its objects fit within the includeObjects result limit.',
      'The package metadata, object list, and object count are all required for the overview.',
    ],
    currentSequence: [
      {
        tool: 'get_package',
        purpose:
          'Read package metadata plus contained objects and their count with includeObjects=true.',
        evidence: [
          implementation(
            'get-package.ts',
            'Tool supports includeObjects and returns objects plus count with package metadata.',
          ),
          integrationEvidence,
        ],
      },
    ],
    projectedSequence: [
      {
        tool: 'sap_read',
        action: 'package_overview',
        purpose:
          'Return package metadata, objects, and object count as one composite read.',
      },
    ],
    projectionRationale:
      'The current surface already composes this overview through get_package(includeObjects=true), so the facade consolidates naming rather than reducing round trips.',
  },
];
