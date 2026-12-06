import {
  WRITE_SAFETY_INVENTORY_SCHEMA_VERSION,
  WRITE_SAFETY_MUTATION_KINDS,
  WRITE_SAFETY_RISK_CLASSES,
  WRITE_SAFETY_SIDE_EFFECTS,
  type WriteSafetyEvidence,
  type WriteSafetyInventoryEntry,
  type WriteSafetyMutationInventory,
  type WriteSafetySurface,
  type WriteSafetySurfaceBinding,
} from './types';

const bind = (
  surface: WriteSafetySurface,
  operations: readonly string[],
  action?: string,
): WriteSafetySurfaceBinding[] =>
  operations.map((operation) => ({
    surface,
    operation,
    ...(action ? { action } : {}),
  }));

const cli = (operations: readonly string[], action?: string) =>
  bind('cli', operations, action);
const dynamicCli = (operations: readonly string[], action?: string) =>
  bind('cli', operations, action).map((binding) => ({
    ...binding,
    availability: 'dynamic-plugin' as const,
  }));
const mcp = (operations: readonly string[], action?: string) =>
  bind('mcp', operations, action);
const sdk = (operations: readonly string[]) =>
  bind('sdk', operations).map((binding) => ({
    ...binding,
    availability: 'programmatic' as const,
  }));

const ev = (
  surface: WriteSafetyEvidence['surface'],
  file: string,
  symbol: string,
  note?: string,
): WriteSafetyEvidence => ({
  surface,
  file,
  symbol,
  ...(note ? { note } : {}),
});

const OBJECT_CREATE_CLI_COMMANDS = [
  'class create',
  'program create',
  'interface create',
  'include create',
  'function group create',
  'function module create',
  'domain create',
  'dataelement create',
  'table create',
  'structure create',
  'ddl create',
  'dcl create',
  'bdef create',
  'badi create',
  'srvd create',
  'srvb create',
] as const;

const SOURCE_WRITE_CLI_COMMANDS = [
  'source put',
  'class write',
  'program write',
  'interface write',
  'include write',
  'function group write',
  'function module write',
  'table write',
  'structure write',
  'ddl write',
  'dcl write',
  'bdef write',
  'badi write',
  'srvd write',
] as const;

const OBJECT_ACTIVATE_CLI_COMMANDS = [
  'class activate',
  'program activate',
  'interface activate',
  'include activate',
  'function group activate',
  'function module activate',
  'domain activate',
  'dataelement activate',
  'table activate',
  'structure activate',
  'ddl activate',
  'dcl activate',
  'bdef activate',
  'badi activate',
  'srvd activate',
  'srvb activate',
  'package activate',
] as const;

const OBJECT_DELETE_CLI_COMMANDS = [
  'class delete',
  'program delete',
  'interface delete',
  'include delete',
  'function group delete',
  'function module delete',
  'domain delete',
  'dataelement delete',
  'table delete',
  'structure delete',
  'ddl delete',
  'dcl delete',
  'bdef delete',
  'badi delete',
  'srvd delete',
  'srvb delete',
  'package delete',
] as const;

const CHECKOUT_OBJECT_CLI_COMMANDS = [
  'checkout class',
  'checkout interface',
  'checkout program',
  'checkout domain',
  'checkout dataelement',
  'checkout table',
  'checkout functiongroup',
  'checkout ddl',
  'checkout dcl',
] as const;

export const WRITE_SAFETY_MUTATION_ENTRIES: readonly WriteSafetyInventoryEntry[] =
  [
    {
      id: 'control.read.source',
      title: 'Read ABAP source (baseline control)',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['get_source']),
        ...cli(['source get']),
        ...sdk(['getSource']),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'none',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/get-source.ts',
          'registerGetSourceTool',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/source/service.ts',
          'getSource',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Sparse read-only control; read operations are not exhaustively inventoried.',
    },
    {
      id: 'control.read.transport',
      title: 'Read transport metadata (baseline control)',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['cts_get_transport', 'cts_list_transports']),
        ...cli(['cts tr get', 'cts tr list']),
        ...sdk(['CtsTransportLifecycleService.getTransport']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'direct-input',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/cts-get-transport.ts',
          'registerCtsGetTransportTool',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-lifecycle.ts',
          'CtsTransportLifecycleService',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'control.read.gcts_config',
      title: 'Read gCTS repository configuration (mixed-action baseline)',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['gcts_config'], 'get'),
        ...mcp(['gcts_config'], 'list'),
        ...cli(['gcts config'], 'get'),
        ...cli(['gcts config'], 'list'),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsConfigTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Present because gcts_config is mixed-action; write actions are inventoried separately.',
    },
    {
      id: 'local.auth.credentials.write',
      title: 'Write local ADT authentication state',
      riskClass: 'write',
      mutationKind: 'local_state',
      surfaceBindings: [
        ...cli([
          'auth login',
          'auth logout',
          'auth set-default',
          'auth refresh',
        ]),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: [
        'local_credentials',
        'local_filesystem',
        'external_network',
      ],
      evidence: [
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/auth/login.ts',
          'loginCommand',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/auth/logout.ts',
          'logoutCommand',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/auth/refresh.ts',
          'refreshCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Credential creation, refresh, default selection, and removal are local operational mutations, not SAP repository mutations.',
    },
    {
      id: 'sap.repository.object.create',
      title: 'Create an ABAP repository object',
      riskClass: 'write',
      mutationKind: 'create',
      surfaceBindings: [
        ...mcp([
          'create_object',
          'create_badi',
          'create_bdef',
          'create_function_group',
          'create_function_module',
          'create_srvb',
          'create_srvd',
        ]),
        ...cli(OBJECT_CREATE_CLI_COMMANDS),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'optional-input',
      transportRelevance: 'optional-input',
      objectTypes: [
        'PROG',
        'CLAS',
        'INTF',
        'INCL',
        'FUGR',
        'FUNC',
        'DOMA',
        'DTEL',
        'TABL',
        'STRUCT',
        'DDLS',
        'DCLS',
        'BDEF',
        'ENHO',
        'SRVD',
        'SRVB',
      ],
      sideEffects: ['sap_repository', 'sap_lock', 'sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/create-object.ts',
          'registerCreateObjectTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/object/builder.ts',
          'buildObjectCrudCommands',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/srvb/index.ts',
          'srvbCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Covers generic and type-specific creation surfaces. Exact supported type sets vary by object handler.',
    },
    {
      id: 'sap.repository.package.create',
      title: 'Create an ABAP package',
      riskClass: 'write',
      mutationKind: 'create',
      surfaceBindings: [...mcp(['create_package']), ...cli(['package create'])],
      objectRelevance: 'direct-input',
      packageRelevance: 'direct-input',
      transportRelevance: 'optional-input',
      objectTypes: ['DEVC'],
      sideEffects: ['sap_repository', 'sap_lock', 'sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/create-package.ts',
          'registerCreatePackageTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/package/create.ts',
          'packageCreateCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.repository.object.write',
      title: 'Write ABAP object source',
      riskClass: 'write',
      mutationKind: 'update',
      surfaceBindings: [
        ...mcp(['update_source', 'changeset_add']),
        ...cli([...SOURCE_WRITE_CLI_COMMANDS, 'changeset add']),
        ...sdk(['ChangesetService.add']),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      objectTypes: [
        'PROG',
        'CLAS',
        'INTF',
        'INCL',
        'FUGR',
        'FUNC',
        'TABL',
        'DDLS',
        'DCLS',
        'BDEF',
        'ENHO',
        'SRVD',
      ],
      sideEffects: ['sap_repository', 'sap_lock', 'sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/update-source.ts',
          'registerUpdateSourceTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/changeset-add.ts',
          'registerChangesetAddTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/source.ts',
          'sourceCommand',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/object/builder.ts',
          'persistSourceWithReleasedLock',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'Some CLI object write commands accept --activate; input evaluation must treat those invocations as activation as well.',
      notes:
        'Lock correlation can record the object in the supplied transport even though no separate transport-object endpoint is invoked.',
    },
    {
      id: 'sap.repository.object.clone',
      title: 'Clone an ABAP repository object',
      riskClass: 'write',
      mutationKind: 'create',
      surfaceBindings: [...mcp(['clone_object'])],
      objectRelevance: 'direct-input',
      packageRelevance: 'unknown',
      transportRelevance: 'optional-input',
      objectTypes: ['PROG', 'CLAS', 'INTF'],
      sideEffects: ['sap_repository', 'sap_lock', 'sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/clone-object.ts',
          'registerCloneObjectTool',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.repository.checkin',
      title: 'Check in serialized local objects to SAP',
      riskClass: 'activation',
      mutationKind: 'upsert',
      surfaceBindings: [
        ...mcp(['checkin']),
        ...cli(['checkin']),
        ...dynamicCli(['export', 'deploy']),
        ...sdk(['CheckinService.checkin', 'applyPlan']),
      ],
      objectRelevance: 'derived',
      packageRelevance: 'optional-input',
      transportRelevance: 'optional-input',
      sideEffects: [
        'sap_repository',
        'sap_activation',
        'sap_lock',
        'sap_transport',
        'local_filesystem',
      ],
      evidence: [
        ev(
          'adt-services',
          'packages/adt-services/src/services/checkin/service.ts',
          'CheckinService',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/checkin/apply.ts',
          'applyPlan',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/checkin.ts',
          'registerCheckinTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/checkin.ts',
          'checkinCommand',
        ),
        ev(
          'plugin',
          'packages/adt-export/src/commands/export.ts',
          'exportCommand',
        ),
        ev(
          'plugin',
          'packages/adt-export/src/commands/export-deploy.ts',
          'deployAndMapResults',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'dryRun=true performs no SAP mutation; activate defaults true and controls whether activation occurs after save.',
      notes:
        'Classed as activation because activation is the default terminal effect; mutationKind preserves the upsert nature. The first-party export/deploy command plugin is a config-loaded equivalent surface with additional package-preparation behavior.',
    },
    {
      id: 'sap.repository.roundtrip',
      title:
        'Deploy serialized objects to SAP and reimport them for comparison',
      riskClass: 'activation',
      mutationKind: 'upsert',
      surfaceBindings: [...dynamicCli(['roundtrip'])],
      objectRelevance: 'derived',
      packageRelevance: 'optional-input',
      transportRelevance: 'optional-input',
      sideEffects: [
        'sap_repository',
        'sap_activation',
        'sap_lock',
        'sap_transport',
        'local_filesystem',
      ],
      evidence: [
        ev(
          'plugin',
          'packages/adt-export/src/commands/roundtrip.ts',
          'roundtripCommand',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'activate defaults true; keepTmp only changes local cleanup behavior.',
      notes:
        'Config-loaded first-party plugin command. It deploys before reimporting/comparing, so it is not a read-only diff.',
    },
    {
      id: 'sap.activation.object',
      title: 'Activate ABAP objects or packages',
      riskClass: 'activation',
      mutationKind: 'activate',
      surfaceBindings: [
        ...mcp(['activate_object', 'activate_package']),
        ...cli(OBJECT_ACTIVATE_CLI_COMMANDS),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'none',
      objectTypes: [
        'PROG',
        'CLAS',
        'INTF',
        'INCL',
        'FUGR',
        'FUNC',
        'DOMA',
        'DTEL',
        'TABL',
        'STRUCT',
        'DDLS',
        'DCLS',
        'BDEF',
        'ENHO',
        'SRVD',
        'SRVB',
        'DEVC',
      ],
      sideEffects: ['sap_activation', 'sap_repository'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/activate-object.ts',
          'registerActivateObjectTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/activate-package.ts',
          'registerActivatePackageTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/object/builder.ts',
          'buildObjectCrudCommands',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.activation.selection',
      title: 'Activate objects selected from files, a package, or a transport',
      riskClass: 'activation',
      mutationKind: 'activate',
      surfaceBindings: [...dynamicCli(['activate'])],
      objectRelevance: 'derived',
      packageRelevance: 'optional-input',
      transportRelevance: 'optional-input',
      sideEffects: ['sap_activation', 'sap_repository'],
      evidence: [
        ev(
          'plugin',
          'packages/adt-export/src/commands/activate.ts',
          'activateCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Config-loaded first-party plugin command. The object set is selector-dependent rather than one direct object argument.',
    },
    {
      id: 'sap.activation.changeset_commit',
      title: 'Commit and batch-activate a source-write changeset',
      riskClass: 'activation',
      mutationKind: 'activate',
      surfaceBindings: [
        ...mcp(['changeset_commit']),
        ...cli(['changeset commit']),
        ...sdk(['ChangesetService.commit']),
      ],
      objectRelevance: 'derived',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      sideEffects: ['sap_activation', 'sap_repository', 'sap_lock'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/changeset-commit.ts',
          'registerChangesetCommitTool',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/changeset/service.ts',
          'ChangesetService',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'The objects are derived from previously staged changeset entries rather than direct command arguments.',
    },
    {
      id: 'sap.repository.object.delete',
      title: 'Delete an ABAP repository object or package',
      riskClass: 'destructive_delete',
      mutationKind: 'delete',
      surfaceBindings: [
        ...mcp([
          'delete_object',
          'delete_badi',
          'delete_bdef',
          'delete_function_module',
          'delete_srvb',
          'delete_srvd',
        ]),
        ...cli(OBJECT_DELETE_CLI_COMMANDS),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      objectTypes: [
        'PROG',
        'CLAS',
        'INTF',
        'INCL',
        'FUGR',
        'FUNC',
        'DOMA',
        'DTEL',
        'TABL',
        'STRUCT',
        'DDLS',
        'DCLS',
        'BDEF',
        'ENHO',
        'SRVD',
        'SRVB',
        'DEVC',
      ],
      sideEffects: ['sap_repository', 'sap_lock', 'sap_transport'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/delete-object.ts',
          'registerDeleteObjectTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/object/builder.ts',
          'deleteWithReleasedLock',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/package/delete.ts',
          'packageDeleteCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.service_binding.publish',
      title: 'Publish a RAP service binding',
      riskClass: 'external_side_effects',
      mutationKind: 'publish',
      surfaceBindings: [
        ...mcp(['publish_service_binding']),
        ...cli(['srvb publish']),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      objectTypes: ['SRVB'],
      sideEffects: ['sap_repository', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/publish-service-binding.ts',
          'registerPublishServiceBindingTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/srvb/index.ts',
          'srvbCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Publishing changes externally reachable service availability in addition to repository state.',
    },
    {
      id: 'sap.service_binding.unpublish',
      title: 'Unpublish a RAP service binding',
      riskClass: 'external_side_effects',
      mutationKind: 'unpublish',
      surfaceBindings: [...mcp(['unpublish_srvb']), ...cli(['srvb unpublish'])],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      objectTypes: ['SRVB'],
      sideEffects: ['sap_repository', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/unpublish-srvb.ts',
          'registerUnpublishSrvbTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/srvb/index.ts',
          'srvbCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.lock.acquire',
      title: 'Acquire an SAP object lock',
      riskClass: 'write',
      mutationKind: 'lock',
      surfaceBindings: [...mcp(['lock_object']), ...cli(['lock'])],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      sideEffects: ['sap_lock', 'sap_transport', 'local_filesystem'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/lock-object.ts',
          'registerLockObjectTool',
        ),
        ev('cli', 'packages/adt-cli/src/lib/commands/lock.ts', 'lockCommand'),
      ],
      confidence: 'source-backed',
      notes:
        'The CLI/ADK lock path can persist lock handles in the local lock registry for crash recovery.',
    },
    {
      id: 'sap.lock.release',
      title: 'Release SAP object locks',
      riskClass: 'write',
      mutationKind: 'unlock',
      surfaceBindings: [
        ...mcp(['unlock_object']),
        ...cli(['unlock', 'locks cleanup']),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      sideEffects: ['sap_lock', 'local_filesystem'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/unlock-object.ts',
          'registerUnlockObjectTool',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/unlock.ts',
          'unlockCommand',
        ),
        ev('cli', 'packages/adt-cli/src/lib/commands/locks.ts', 'locksCommand'),
      ],
      confidence: 'source-backed',
    },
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
      id: 'sap.session.connect',
      title: 'Bind an MCP session to a SAP client',
      riskClass: 'write',
      mutationKind: 'local_state',
      surfaceBindings: [...mcp(['sap_connect'])],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['local_session_state', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-connect.ts',
          'registerSapConnectTool',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Verification is a read, but the tool mutates server-side session routing state. It is intentionally not a repository write.',
    },
    {
      id: 'sap.session.disconnect',
      title: 'Release an MCP-bound SAP session',
      riskClass: 'write',
      mutationKind: 'local_state',
      surfaceBindings: [...mcp(['sap_disconnect'])],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['local_session_state', 'sap_lock', 'sap_security_session'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-disconnect.ts',
          'registerSapDisconnectTool',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Session cleanup can release SAP locks and delete the SAP security session.',
    },
    {
      id: 'sap.changeset.begin',
      title: 'Begin a source-write changeset',
      riskClass: 'write',
      mutationKind: 'local_state',
      surfaceBindings: [
        ...mcp(['changeset_begin']),
        ...cli(['changeset begin']),
        ...sdk(['ChangesetService.begin']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: ['local_session_state', 'sap_lock'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/changeset-begin.ts',
          'registerChangesetBeginTool',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/changeset/service.ts',
          'ChangesetService',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'force=true first rolls back an existing changeset and may release SAP locks.',
    },
    {
      id: 'sap.changeset.rollback',
      title: 'Roll back a source-write changeset',
      riskClass: 'write',
      mutationKind: 'unlock',
      surfaceBindings: [
        ...mcp(['changeset_rollback']),
        ...cli(['changeset rollback']),
        ...sdk(['ChangesetService.rollback']),
      ],
      objectRelevance: 'derived',
      packageRelevance: 'derived',
      transportRelevance: 'optional-input',
      sideEffects: ['sap_lock', 'local_session_state'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/changeset-rollback.ts',
          'registerChangesetRollbackTool',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/changeset/service.ts',
          'ChangesetService',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'SAP source PUTs are not reverted; rollback releases locks and changes local/session state only.',
    },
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
    {
      id: 'sap.gcts.repository.create',
      title: 'Create a gCTS repository registration',
      riskClass: 'transport_mutation',
      mutationKind: 'create',
      surfaceBindings: [
        ...mcp(['gcts_create_repo']),
        ...cli(['gcts repo create']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport', 'external_git', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsCreateRepoTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.gcts.repository.clone',
      title: 'Clone a gCTS repository into SAP',
      riskClass: 'transport_mutation',
      mutationKind: 'repository_sync',
      surfaceBindings: [
        ...mcp(['gcts_clone_repo']),
        ...cli(['gcts repo clone']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport', 'external_git', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsCloneRepoTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.gcts.repository.pull',
      title: 'Pull external Git content into a gCTS repository/SAP system',
      riskClass: 'transport_mutation',
      mutationKind: 'repository_sync',
      surfaceBindings: [...mcp(['gcts_pull']), ...cli(['gcts repo pull'])],
      objectRelevance: 'derived',
      packageRelevance: 'derived',
      transportRelevance: 'derived',
      sideEffects: [
        'sap_repository',
        'sap_transport',
        'external_git',
        'external_network',
      ],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsPullTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.gcts.repository.push',
      title: 'Push a gCTS repository to external Git',
      riskClass: 'external_side_effects',
      mutationKind: 'repository_sync',
      surfaceBindings: [...cli(['gcts repo push'])],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['external_git', 'external_network'],
      evidence: [
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
      notes: 'Currently CLI-only in the built-in/static surface inventory.',
    },
    {
      id: 'sap.gcts.branch.write',
      title: 'Create, switch, or check out a gCTS branch',
      riskClass: 'transport_mutation',
      mutationKind: 'branch_mutation',
      surfaceBindings: [
        ...mcp([
          'gcts_create_branch',
          'gcts_checkout_branch',
          'gcts_switch_branch',
        ]),
        ...cli([
          'gcts branch create',
          'gcts branch switch',
          'gcts repo checkout',
        ]),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport', 'external_git', 'external_network'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsCreateBranchTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsCheckoutBranchTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.gcts.branch.delete',
      title: 'Delete a gCTS branch',
      riskClass: 'destructive_delete',
      mutationKind: 'delete',
      surfaceBindings: [...cli(['gcts branch delete'])],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport', 'external_git'],
      evidence: [
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
      notes: 'Currently CLI-only in the built-in/static surface inventory.',
    },
    {
      id: 'sap.gcts.commit',
      title: 'Commit gCTS repository state',
      riskClass: 'external_side_effects',
      mutationKind: 'repository_sync',
      surfaceBindings: [...mcp(['gcts_commit']), ...cli(['gcts commit'])],
      objectRelevance: 'derived',
      packageRelevance: 'derived',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport', 'external_git'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsCommitTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.gcts.repository.delete',
      title: 'Delete a gCTS repository registration',
      riskClass: 'destructive_delete',
      mutationKind: 'delete',
      surfaceBindings: [
        ...mcp(['gcts_delete_repo']),
        ...cli(['gcts repo delete']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport', 'external_git'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsDeleteRepoTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
    },
    {
      id: 'sap.gcts.config.write',
      title: 'Set or unset gCTS repository configuration',
      riskClass: 'write',
      mutationKind: 'configure',
      surfaceBindings: [
        ...mcp(['gcts_config'], 'set'),
        ...mcp(['gcts_config'], 'unset'),
        ...cli(['gcts config'], 'set'),
        ...cli(['gcts config'], 'unset'),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'derived',
      sideEffects: ['sap_transport', 'external_git'],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-tools.ts',
          'registerGctsConfigTool',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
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
      id: 'sap.strust.certificate.write',
      title: 'Upload or replace a STRUST certificate',
      riskClass: 'write',
      mutationKind: 'upsert',
      surfaceBindings: [...mcp(['upload_cert']), ...cli(['strust put'])],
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
      surfaceBindings: [...mcp(['delete_cert']), ...cli(['strust delete'])],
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
      surfaceBindings: [...mcp(['run_abap']), ...cli(['abap run'])],
      objectRelevance: 'derived',
      packageRelevance: 'optional-input',
      transportRelevance: 'optional-input',
      objectTypes: ['CLAS'],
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
        'keepClass=true leaves the temporary class behind; otherwise deletion is attempted after execution.',
      notes:
        'The executed ABAP can perform arbitrary SAP and external side effects beyond the create/activate/delete lifecycle visible here.',
    },
    {
      id: 'sap.execution.atc_run',
      title: 'Run ATC analysis',
      riskClass: 'external_side_effects',
      mutationKind: 'execute',
      surfaceBindings: [...mcp(['atc_run']), ...dynamicCli(['atc'])],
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
        ev('plugin', 'packages/adt-atc/src/commands/atc.ts', 'atcCommand'),
      ],
      confidence: 'source-backed',
      notes:
        'ATC creates analysis execution state in SAP even though it is not a repository write.',
    },
    {
      id: 'sap.execution.unit_tests',
      title: 'Run ABAP unit tests',
      riskClass: 'external_side_effects',
      mutationKind: 'execute',
      surfaceBindings: [...mcp(['run_unit_tests']), ...dynamicCli(['aunit'])],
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
          'plugin',
          'packages/adt-aunit/src/commands/aunit.ts',
          'aunitCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Test code can mutate system data; coverage collection adds further analysis execution state.',
    },
    {
      id: 'sap.execution.rfc_call',
      title: 'Invoke an arbitrary RFC function module',
      riskClass: 'external_side_effects',
      mutationKind: 'external_call',
      surfaceBindings: [...mcp(['call_rfc']), ...cli(['rfc'])],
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

export const WRITE_SAFETY_MUTATION_INVENTORY: WriteSafetyMutationInventory = {
  schemaVersion: WRITE_SAFETY_INVENTORY_SCHEMA_VERSION,
  riskClasses: WRITE_SAFETY_RISK_CLASSES,
  mutationKinds: WRITE_SAFETY_MUTATION_KINDS,
  sideEffects: WRITE_SAFETY_SIDE_EFFECTS,
  derivation: {
    method: 'checked-source-backed-manifest',
    checkedSources: [
      'packages/adt-mcp/src/lib/tools/index.ts actual registerTools wiring',
      'packages/adt-mcp/src/lib/tools/scope-catalogue.ts MCP operation classes',
      'packages/adt-cli/src/lib/cli.ts built-in Commander command tree',
      'entry evidence files and symbols',
    ],
    boundary: [
      'Built-in/static CLI commands are checked from the Commander tree; commands loaded only through user-configured dynamic plugins cannot be exhaustively known by this artifact.',
      'Registered MCP tools are checked through the MCP tool registry and scope catalogue; tools registered by a downstream embedding server outside registerTools are outside this inventory.',
      'Public service-level SDK operations are included where stable, but the ADK object model and low-level adt-client contract/fetch API are not exhaustively inventoried in this slice.',
      'Direct REST callers can use the authenticated generic fetch/proxy/repl escape hatches; those entries are input-dependent and intentionally not decomposed into every SAP endpoint.',
      'Read-only operations are sparse controls only, except where a mixed-action operation needs a read baseline.',
      'Optional output-file parameters on primarily read-only commands are not exhaustively modelled as local writes in this slice; primary-purpose file materialization commands are included.',
    ],
  },
  entries: WRITE_SAFETY_MUTATION_ENTRIES,
};

/** Return entries matching an exact surface operation, optionally narrowed by action. */
export function findWriteSafetyOperations(
  surface: WriteSafetySurface,
  operation: string,
  action?: string,
): readonly WriteSafetyInventoryEntry[] {
  const seen = new Set<string>();
  const matches: WriteSafetyInventoryEntry[] = [];
  for (const entry of WRITE_SAFETY_MUTATION_ENTRIES) {
    const matched = entry.surfaceBindings.some(
      (binding) =>
        binding.surface === surface &&
        binding.operation === operation &&
        (action === undefined ||
          binding.action === undefined ||
          binding.action === action),
    );
    if (matched && !seen.has(entry.id)) {
      seen.add(entry.id);
      matches.push(entry);
    }
  }
  return matches;
}

/** Exact binding lookup for policy code that knows surface, operation, and action. */
export function findWriteSafetyBinding(
  surface: WriteSafetySurface,
  operation: string,
  action?: string,
): WriteSafetyInventoryEntry | undefined {
  return WRITE_SAFETY_MUTATION_ENTRIES.find((entry) =>
    entry.surfaceBindings.some(
      (binding) =>
        binding.surface === surface &&
        binding.operation === operation &&
        binding.action === action,
    ),
  );
}
