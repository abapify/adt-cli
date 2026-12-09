import { cli, dynamicCli, mcp, ev } from './entry-utils';
import type { WriteSafetyInventoryEntry } from './types';

export const WRITE_SAFETY_EXTERNAL_ENTRIES: readonly WriteSafetyInventoryEntry[] =
  [
    {
      id: 'sap.strust.certificate.write',
      title: 'Upload or replace a STRUST certificate',
      riskClass: 'write',
      mutationKind: 'upsert',
      surfaceBindings: [
        ...mcp(['upload_cert']),
        ...mcp(['sap_admin'], 'certificates_upload'),
        ...cli(['strust put']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['sap_repository', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/upload-cert.ts',
          'registerUploadCertTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/certificate-operations.ts',
          'executeUploadCertificateMutation',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/strust/put.ts',
          'strustPutCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.strust.certificate.delete',
      title: 'Delete a STRUST certificate',
      riskClass: 'destructive_delete',
      mutationKind: 'delete',
      surfaceBindings: [
        ...mcp(['delete_cert']),
        ...mcp(['sap_admin'], 'certificates_delete'),
        ...cli(['strust delete']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['sap_repository', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/delete-cert.ts',
          'registerDeleteCertTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/certificate-operations.ts',
          'executeDeleteCertificateMutation',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/strust/delete.ts',
          'strustDeleteCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.execution.abap_run',
      title: 'Execute arbitrary ABAP through a temporary class',
      riskClass: 'external_side_effects',
      mutationKind: 'execute',
      surfaceBindings: [
        {
          surface: 'mcp',
          operation: 'run_abap',
          additionalRiskClasses: ['activation'],
        },
        {
          surface: 'cli',
          operation: 'abap run',
          additionalRiskClasses: ['activation', 'destructive_delete'],
        },
      ],
      objectRelevance: 'derived',
      packageRelevance: 'optional-input',
      transportRelevance: 'optional-input',
      objectTypes: ['CLAS'],
      conditionalRiskClasses: ['destructive_delete'],
      sideEffects: [
        'sap_external_execution',
        'sap_repository',
        'sap_activation',
        'sap_lock',
        'sap_transport',
      ],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/run-abap.ts',
          'registerRunAbapTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/abap/run.ts',
          'createTempClass',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'MCP attempts deletion only when it created the temporary class and keepClass=false; reusing an existing class leaves it in place even when keepClass=false. CLI cleanup has no keepClass option.',
      notes:
        'The executed ABAP can perform arbitrary SAP and external side effects beyond the create/activate/delete lifecycle visible here.',
    },
    {
      id: 'sap.execution.atc_run',
      title: 'Run ATC analysis',
      riskClass: 'external_side_effects',
      mutationKind: 'execute',
      surfaceBindings: [
        ...mcp(['atc_run']),
        ...mcp(['sap_quality'], 'atc_run'),
        ...dynamicCli(['atc']),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      sideEffects: ['sap_analysis_execution'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/atc-run.ts',
          'registerAtcRunTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-quality.ts',
          'registerSapQualityTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/atc-operations.ts',
          'executeAtcRunOperation',
        ),
        ev('plugin', 'packages/adt-atc/src/commands/atc.ts', 'atcCommand'),
      ],
      confidence: 'source-backed',
      notes:
        'ATC creates analysis execution state in SAP even though it is not a repository write. The sap_quality#atc_run facade binding is the same external execution operation surfaced through the partial quality facade.',
    },
    {
      id: 'sap.execution.unit_tests',
      title: 'Run ABAP unit tests',
      riskClass: 'external_side_effects',
      mutationKind: 'execute',
      surfaceBindings: [
        ...mcp(['run_unit_tests']),
        ...mcp(['sap_quality'], 'unit_tests'),
        ...dynamicCli(['aunit']),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'none',
      sideEffects: ['sap_analysis_execution', 'sap_external_execution'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/run-unit-tests.ts',
          'registerRunUnitTestsTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-quality.ts',
          'registerSapQualityTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/unit-test-operations.ts',
          'executeUnitTestsOperation',
        ),
        ev(
          'plugin',
          'packages/adt-aunit/src/commands/aunit.ts',
          'aunitCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Test code can mutate system data; coverage collection adds further analysis execution state. The sap_quality#unit_tests facade binding is the same external execution operation surfaced through the partial quality facade.',
    },
    {
      id: 'sap.execution.rfc_call',
      title: 'Invoke an arbitrary RFC function module',
      riskClass: 'external_side_effects',
      mutationKind: 'external_call',
      surfaceBindings: [
        ...mcp(['call_rfc']),
        ...mcp(['sap_admin'], 'rfc'),
        ...cli(['rfc']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'unknown',
      sideEffects: ['sap_external_execution', 'external_network', 'unknown'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/call-rfc.ts',
          'registerCallRfcTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/rfc-operations.ts',
          'executeRfcCall',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/rfc/index.ts',
          'rfcCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'The function module decides whether the call is read-only, mutating, or externally visible; the inventory cannot infer that statically.',
    },
    {
      id: 'sap.rest.dynamic_fetch',
      title: 'Invoke an arbitrary authenticated ADT REST request',
      riskClass: 'external_side_effects',
      mutationKind: 'dynamic_request',
      surfaceBindings: [...cli(['fetch'])],
      objectRelevance: 'unknown',
      packageRelevance: 'unknown',
      transportRelevance: 'unknown',
      sideEffects: ['external_network', 'local_filesystem', 'unknown'],
      evidence: [
        ev('cli', 'packages/adt-cli/src/lib/commands/fetch.ts', 'fetchCommand'),
      ],
      confidence: 'partially-inferred',
      inputDependent:
        'The method, URL, body, and headers determine whether the request is read, write, activation, transport mutation, delete, or external execution.',
      notes:
        'This is an explicit escape hatch. A later evaluator must not downgrade it without method/URL-aware policy.',
    },
    {
      id: 'sap.rest.interactive_navigator',
      title: 'Interactively invoke ADT REST hypermedia links',
      riskClass: 'external_side_effects',
      mutationKind: 'dynamic_request',
      surfaceBindings: [...cli(['repl'])],
      objectRelevance: 'unknown',
      packageRelevance: 'unknown',
      transportRelevance: 'unknown',
      sideEffects: ['external_network', 'local_process', 'unknown'],
      evidence: [
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/repl/index.ts',
          'createReplCommand',
        ),
      ],
      confidence: 'partially-inferred',
      inputDependent:
        'The interactive user selects methods/links at runtime; static inventory cannot enumerate them.',
    },
  ];
