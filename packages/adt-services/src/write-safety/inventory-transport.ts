import { cli, mcp, sdk, ev } from './entry-utils';
import type { WriteSafetyInventoryEntry } from './types';

export const WRITE_SAFETY_TRANSPORT_ENTRIES: readonly WriteSafetyInventoryEntry[] =
  [
    {
      id: 'sap.transport.request.create',
      title: 'Create a transport request',
      riskClass: 'transport_mutation',
      mutationKind: 'transport_create',
      surfaceBindings: [
        ...mcp(['cts_create_transport']),
        ...cli(['cts tr create']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/cts-create-transport.ts',
          'registerCtsCreateTransportTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tr/create.ts',
          'ctsCreateCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.transport.task.create',
      title: 'Create a transport task',
      riskClass: 'transport_mutation',
      mutationKind: 'transport_task_create',
      surfaceBindings: [
        ...mcp(['cts_create_task']),
        ...mcp(['sap_transport'], 'create_task'),
        ...cli(['cts tr task create']),
        ...sdk(['CtsTransportLifecycleService.createTask']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'required-input',
      sideEffects: ['sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/cts-create-task.ts',
          'registerCtsCreateTaskTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-transport.ts',
          'registerSapTransportTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportCreateTask',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-lifecycle.ts',
          'createTask',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.transport.request.update',
      title: 'Update transport request metadata',
      riskClass: 'transport_mutation',
      mutationKind: 'transport_update',
      surfaceBindings: [
        ...mcp(['cts_update_transport']),
        ...cli(['cts tr set']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'required-input',
      sideEffects: ['sap_transport', 'sap_lock'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/cts-update-transport.ts',
          'registerCtsUpdateTransportTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tr/set.ts',
          'ctsSetCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.transport.request.release',
      title: 'Release a transport request',
      riskClass: 'transport_mutation',
      mutationKind: 'transport_release',
      surfaceBindings: [
        ...mcp(['cts_release_transport']),
        ...cli(['cts tr release']),
        ...sdk(['CtsTransportLifecycleService.release']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'required-input',
      sideEffects: ['sap_transport', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/cts-release-transport.ts',
          'registerCtsReleaseTransportTool',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-lifecycle.ts',
          'release',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'releaseAll=true first releases modifiable tasks before releasing the request.',
    },
    {
      id: 'sap.transport.request.reassign',
      title: 'Reassign a transport request or tasks',
      riskClass: 'transport_mutation',
      mutationKind: 'transport_reassign',
      surfaceBindings: [
        ...mcp(['cts_reassign_transport']),
        ...cli(['cts tr reassign']),
        ...sdk(['CtsTransportLifecycleService.reassign']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'required-input',
      sideEffects: ['sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/cts-reassign-transport.ts',
          'registerCtsReassignTransportTool',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-lifecycle.ts',
          'reassign',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'recursive=true also reassigns tasks belonging to the request.',
    },
    {
      id: 'sap.transport.request.delete',
      title: 'Delete a transport request',
      riskClass: 'destructive_delete',
      mutationKind: 'transport_delete',
      surfaceBindings: [
        ...mcp(['cts_delete_transport']),
        ...cli(['cts tr delete']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'required-input',
      sideEffects: ['sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/cts-delete-transport.ts',
          'registerCtsDeleteTransportTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tr/delete.ts',
          'ctsDeleteCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.transport.search_configuration.write',
      title: 'Write CTS transport tree search configuration',
      riskClass: 'write',
      mutationKind: 'configure',
      surfaceBindings: [
        ...cli(['cts tree config'], 'edit'),
        ...cli(['cts tree config set']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['sap_repository'],
      evidence: [
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tree/config.ts',
          'treeConfigCommand',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tree/config-set.ts',
          'treeConfigSetCommand',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'The bare cts tree config command is read-only unless --edit is used; the set subcommand always writes.',
    },
  ];
