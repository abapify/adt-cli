import {
  cli,
  dynamicCli,
  mcp,
  sdk,
  ev,
  CHECKOUT_OBJECT_CLI_COMMANDS,
} from './entry-utils';
import type { WriteSafetyInventoryEntry } from './types';

export const WRITE_SAFETY_LOCAL_ENTRIES: readonly WriteSafetyInventoryEntry[] =
  [
    {
      id: 'local.lock_registry.clear',
      title: 'Clear the local persisted lock registry without unlocking SAP',
      riskClass: 'write',
      mutationKind: 'local_state',
      surfaceBindings: [...cli(['locks clear'])],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['local_filesystem'],
      evidence: [
        ev('cli', 'packages/adt-cli/src/lib/commands/locks.ts', 'locksCommand'),
      ],
      confidence: 'source-backed',
      notes:
        'This deliberately does not unlock SAP objects; it only destroys local recovery evidence.',
    },
    {
      id: 'local.import.object_materialize',
      title: 'Materialize one SAP object into local files',
      riskClass: 'write',
      mutationKind: 'local_write',
      surfaceBindings: [
        ...mcp(['import_object']),
        ...cli(['import object', ...CHECKOUT_OBJECT_CLI_COMMANDS]),
        ...sdk(['ImportService.importObject']),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'none',
      sideEffects: ['local_filesystem'],
      evidence: [
        ev(
          'adt-services',
          'packages/adt-services/src/services/import/service.ts',
          'ImportService',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/import-object.ts',
          'registerImportObjectTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/import/object.ts',
          'importObjectCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'SAP access is read-only; the mutation is local filesystem materialization.',
    },
    {
      id: 'local.import.package_materialize',
      title: 'Materialize an SAP package into local files',
      riskClass: 'write',
      mutationKind: 'local_write',
      surfaceBindings: [
        ...mcp(['import_package']),
        ...cli(['import package', 'checkout package']),
        ...sdk(['ImportService.importPackage']),
      ],
      objectRelevance: 'derived',
      packageRelevance: 'required-input',
      transportRelevance: 'none',
      sideEffects: ['local_filesystem'],
      evidence: [
        ev(
          'adt-services',
          'packages/adt-services/src/services/import/service.ts',
          'ImportService',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/import-package.ts',
          'registerImportPackageTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/import/package.ts',
          'importPackageCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'local.import.transport_materialize',
      title: 'Materialize transport contents into local files',
      riskClass: 'write',
      mutationKind: 'local_write',
      surfaceBindings: [
        ...mcp(['import_transport']),
        ...cli(['import transport']),
        ...sdk(['ImportService.importTransport']),
      ],
      objectRelevance: 'derived',
      packageRelevance: 'derived',
      transportRelevance: 'required-input',
      sideEffects: ['local_filesystem'],
      evidence: [
        ev(
          'adt-services',
          'packages/adt-services/src/services/import/service.ts',
          'ImportService',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/import-transport.ts',
          'registerImportTransportTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/import/transport.ts',
          'importTransportCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'local.flow.workspace_checkout',
      title: 'Materialize a transport boundary into a confined workspace',
      riskClass: 'destructive_delete',
      mutationKind: 'local_write',
      surfaceBindings: [
        ...mcp(['flow_checkout_tr']),
        ...dynamicCli(['flow checkout tr']),
      ],
      objectRelevance: 'derived',
      packageRelevance: 'derived',
      transportRelevance: 'required-input',
      sideEffects: ['local_workspace', 'local_filesystem'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/flow-checkout-tr.ts',
          'registerFlowCheckoutTrTool',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'partial and indexOnInexact change what is materialized, but workspace writes/overwrites remain possible.',
      notes:
        'The destructive class reflects the tool registration destructiveHint for local workspace reconciliation, not SAP deletion.',
    },
    {
      id: 'local.flow.workspace_index',
      title: 'Persist a transport inventory into a confined workspace',
      riskClass: 'write',
      mutationKind: 'local_write',
      surfaceBindings: [
        ...mcp(['flow_index_tr']),
        ...dynamicCli(['flow index tr']),
      ],
      objectRelevance: 'derived',
      packageRelevance: 'derived',
      transportRelevance: 'required-input',
      sideEffects: ['local_workspace', 'local_filesystem'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/flow-index-tr.ts',
          'registerFlowIndexTrTool',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'local.codegen.generate',
      title: 'Generate local code/contracts from ADT discovery metadata',
      riskClass: 'write',
      mutationKind: 'local_write',
      surfaceBindings: [...dynamicCli(['codegen', 'codegen contracts'])],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['local_filesystem', 'local_process', 'external_network'],
      evidence: [
        ev(
          'plugin',
          'packages/adt-codegen/src/commands/codegen.ts',
          'codegenCommand',
        ),
        ev(
          'plugin',
          'packages/adt-codegen/src/commands/contracts.ts',
          'contractsCommand',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'Output locations come from CLI options and adt.config.ts; contracts can fetch discovery from SAP when no cache exists.',
      notes:
        'Config-loaded first-party plugin commands. They mutate local generated artifacts, not SAP repository objects.',
    },
    {
      id: 'local.proxy.server',
      title: 'Start a local ADT proxy server',
      riskClass: 'external_side_effects',
      mutationKind: 'network_server',
      surfaceBindings: [...cli(['proxy'])],
      objectRelevance: 'unknown',
      packageRelevance: 'unknown',
      transportRelevance: 'unknown',
      sideEffects: [
        'local_process',
        'local_session_state',
        'external_network',
        'unknown',
      ],
      evidence: [
        ev('cli', 'packages/adt-cli/src/lib/commands/proxy.ts', 'proxyCommand'),
      ],
      confidence: 'partially-inferred',
      notes:
        'The listener itself is a local operational side effect; forwarded requests can include any SAP mutation accepted by the target.',
    },
  ];
