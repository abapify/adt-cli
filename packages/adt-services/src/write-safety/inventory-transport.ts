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
        ...mcp(['sap_transport'], 'create_request_with_task'),
        ...cli(['cts tr create']),
        ...sdk(['CtsTransportCreateRequestService.createRequestWithTask']),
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
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-create-request.ts',
          'createRequestWithTask',
        ),
        ev(
          'adk',
          'packages/adk/src/objects/cts/transport/transport.ts',
          'static async create',
          'Typed useraction=newrequest creation path used by the canonical CLI composite.',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Fine-grained MCP cts_create_transport uses the separate non-useraction create implementation and is not evidence of initial task creation; canonical CLI and facade composite creation use the ADK nested-task path.',
    },
    {
      id: 'sap.transport.task.create',
      title: 'Create a transport task',
      riskClass: 'transport_mutation',
      mutationKind: 'transport_task_create',
      surfaceBindings: [
        ...mcp(['cts_create_task']),
        ...mcp(['sap_transport'], 'create_task'),
        ...mcp(['sap_transport'], 'create_request_with_task'),
        ...cli(['cts tr task create']),
        ...cli(['cts tr create']),
        ...sdk(['CtsTransportLifecycleService.createTask']),
        ...sdk(['CtsTransportCreateRequestService.createRequestWithTask']),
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
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-create-request.ts',
          'createRequestWithTask',
          'Composite creation verification proves the initial nested task exists.',
        ),
        ev(
          'adk',
          'packages/adk/src/objects/cts/transport/transport.ts',
          'static async create',
          'The typed newrequest body includes the initial nested task owner.',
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
        ...mcp(['sap_transport'], 'update'),
        ...cli(['cts tr set']),
        ...sdk(['CtsTransportLifecycleService.update']),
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
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-transport.ts',
          'registerSapTransportTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportUpdate',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tr/set.ts',
          'ctsSetCommand',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-lifecycle.ts',
          'update',
          'Single shared mutation implementation used by CLI, fine-grained MCP, and facade update.',
        ),
        ev(
          'adk',
          'packages/adk/src/objects/cts/transport/transport.ts',
          'update',
          'The ADK update decorator acquires and releases the lock; the typed PUT carries the active lockHandle query.',
        ),
        ev(
          'adt-contracts',
          'packages/adt-contracts/src/adt/cts/transportrequests/index.ts',
          'put',
          'Typed contract declares the lockHandle query and schema-built update body.',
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
        ...mcp(['sap_transport'], 'release'),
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
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-transport.ts',
          'registerSapTransportTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportRelease',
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
        ...mcp(['sap_transport'], 'reassign'),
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
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-transport.ts',
          'registerSapTransportTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportReassign',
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
        ...mcp(['sap_transport'], 'delete'),
        ...cli(['cts tr delete']),
        ...sdk(['CtsTransportLifecycleService.delete']),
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
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-transport.ts',
          'registerSapTransportTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportDelete',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tr/delete.ts',
          'ctsDeleteCommand',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-lifecycle.ts',
          'delete',
          'Single shared mutation implementation used by CLI, fine-grained MCP, and facade delete.',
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
