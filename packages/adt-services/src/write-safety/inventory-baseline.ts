import { cli, mcp, sdk, ev } from './entry-utils';
import type { WriteSafetyInventoryEntry } from './types';

export const WRITE_SAFETY_BASELINE_ENTRIES: readonly WriteSafetyInventoryEntry[] =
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
      id: 'control.read.mcp_read_search_facade',
      title: 'Read SAP objects and search through the partial MCP facade',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['sap_read'], 'source'),
        ...mcp(['sap_read'], 'object'),
        ...mcp(['sap_read'], 'object_structure'),
        ...mcp(['sap_read'], 'package_overview'),
        ...mcp(['sap_read'], 'system_info'),
        ...mcp(['sap_search'], 'objects'),
        ...mcp(['sap_search'], 'object_source'),
        ...mcp(['sap_search'], 'packages'),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'direct-input',
      transportRelevance: 'none',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-read.ts',
          'registerSapReadTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-search.ts',
          'registerSapSearchTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/read-operations.ts',
          'executeSourceRead',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Exact mixed-action read controls for the implemented partial facade slice; unimplemented facade tools and actions remain outside the inventory.',
    },
    {
      id: 'control.read.mcp_quality_facade',
      title:
        'Run syntax checks and local lint helpers through the partial MCP facade',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['sap_quality'], 'syntax_check'),
        ...mcp(['sap_quality'], 'lint'),
        ...mcp(['sap_quality'], 'lint_and_fix'),
        ...mcp(['sap_quality'], 'list_rules'),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-quality.ts',
          'registerSapQualityTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/quality-operations.ts',
          'executeSyntaxCheck',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/quality-operations.ts',
          'executeLintOperation',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Exact mixed-action read controls for the implemented partial quality facade slice. lint, lint_and_fix, and list_rules are local-only and none of the read actions mutates SAP repository state; AUnit unit_tests and ATC atc_run are separately inventoried as safe external execution.',
    },
    {
      id: 'control.read.mcp_admin_facade',
      title:
        'Read SAP system information, service discovery, FLP content, STRUST inventory, and non-config gCTS state through the partial MCP administration facade',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['sap_admin'], 'system_info'),
        ...mcp(['sap_admin'], 'discovery'),
        ...mcp(['sap_admin'], 'flp_list_catalogs'),
        ...mcp(['sap_admin'], 'flp_list_groups'),
        ...mcp(['sap_admin'], 'flp_list_tiles'),
        ...mcp(['sap_admin'], 'flp_get_tile'),
        ...mcp(['sap_admin'], 'certificates_list_pses'),
        ...mcp(['sap_admin'], 'certificates_list'),
        ...mcp(['sap_admin'], 'gcts_list_repos'),
        ...mcp(['sap_admin'], 'gcts_get_repo'),
        ...mcp(['sap_admin'], 'gcts_list_branches'),
        ...mcp(['sap_admin'], 'gcts_log'),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-admin.ts',
          'registerSapAdminTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/read-operations.ts',
          'executeSystemInfoRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/read-operations.ts',
          'executeDiscoveryRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/flp-operations.ts',
          'executeListFlpCatalogsRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/flp-operations.ts',
          'executeListFlpGroupsRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/flp-operations.ts',
          'executeListFlpTilesRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/flp-operations.ts',
          'executeGetFlpTileRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/certificate-operations.ts',
          'executeListPsesRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/certificate-operations.ts',
          'executeListCertificatesRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
          'executeGctsListReposRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
          'executeGctsGetRepoRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
          'executeGctsListBranchesRead',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
          'executeGctsLogRead',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Exact mixed-action read controls for the implemented partial administration facade slice. connect and disconnect are separately inventoried as transport-control local-state mutations; rfc and certificate upload/delete are separately inventoried as write/external-side-effects operations; coarse gcts, mutating gCTS action names, coarse certificates dispatch, generic operation dispatch, and all other administration actions remain unimplemented and unbound. The four FLP bindings, two STRUST certificate/PSE read bindings, and four non-config gCTS read bindings are read-only aliases over shared operation implementations and perform no repository mutation. gCTS repository ids are ancillary-service routing identifiers and are not object, package, or transport policy evidence.',
    },
    {
      id: 'control.read.mcp_navigate_facade',
      title: 'Navigate SAP objects through the partial MCP facade',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['sap_navigate'], 'definition'),
        ...mcp(['sap_navigate'], 'references'),
        ...mcp(['sap_navigate'], 'callers'),
        ...mcp(['sap_navigate'], 'callees'),
        ...mcp(['sap_navigate'], 'impact'),
        ...mcp(['sap_navigate'], 'type_hierarchy'),
      ],
      objectRelevance: 'direct-input',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-navigate.ts',
          'registerSapNavigateTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/navigation-operations.ts',
          'executeFindReferences',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/navigation-operations.ts',
          'executeImpact',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Exact mixed-action read controls for the implemented navigation facade slice. impact is explicitly a deterministic client-side references+callers composite, not a SAP-native endpoint.',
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
      id: 'control.read.mcp_transport_facade',
      title: 'Inspect SAP transports through the partial MCP facade',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['sap_transport'], 'inspect_current'),
        ...mcp(['sap_transport'], 'list'),
        ...mcp(['sap_transport'], 'inspect'),
        ...mcp(['sap_transport'], 'objects'),
        ...mcp(['sap_transport'], 'metadata'),
        ...cli(['cts tr inspect-current']),
      ],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'optional-input',
      sideEffects: [],
      evidence: [
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-transport.ts',
          'registerSapTransportTool',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportList',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportInspect',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportObjects',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportMetadata',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/transport-operations.ts',
          'executeTransportInspectCurrent',
        ),
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tr/inspect-current.ts',
          'ctsInspectCurrentCommand',
        ),
        ev(
          'adt-services',
          'packages/adt-services/src/services/cts/transport-inspect-current.ts',
          'inspectCurrentCtsTransport',
        ),
      ],
      confidence: 'source-backed',
      inputDependent:
        'inspect_current discovers its transport through read-only selection rather than caller input; list consumes no transport selector; inspect, objects, and metadata require a direct transport number. objects may merge explicit additional transport numbers through the same read-only CTS inventory path.',
      notes:
        'Exact mixed-action read controls for the implemented partial transport facade slice. Write-gated create_task, create_request_with_task, release, and reassign are inventoried separately. Filtered search, update/delete, and other task-management actions remain unimplemented.',
    },
    {
      id: 'control.read.gcts_config',
      title: 'Read gCTS repository configuration (mixed-action baseline)',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [
        ...mcp(['gcts_config'], 'get'),
        ...mcp(['gcts_config'], 'list'),
        ...mcp(['sap_admin'], 'gcts_config_get'),
        ...mcp(['sap_admin'], 'gcts_config_list'),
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
          'mcp',
          'packages/adt-mcp/src/lib/tools/gcts-operations.ts',
          'executeGctsConfig',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-admin.ts',
          'executeAdminGctsConfigGet',
        ),
        ev(
          'mcp',
          'packages/adt-mcp/src/lib/tools/sap-admin.ts',
          'executeAdminGctsConfigList',
        ),
        ev(
          'plugin',
          'packages/adt-plugin-gcts-cli/src/lib/commands/gcts.ts',
          'gctsCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Present because gcts_config is mixed-action; write actions are inventoried separately. The sap_admin gcts_config_get/gcts_config_list facade bindings are exact read-only aliases over the same shared mixed-action implementation and do not create a divergent write identity; the write-gated gcts_config_set/gcts_config_unset facade aliases are bound separately to sap.gcts.config.write. Repository ids and configuration keys are ancillary-service routing identifiers, not SAP object/package/transport policy evidence.',
    },
    {
      id: 'control.read.cts_tree_config',
      title:
        'Read CTS transport tree search configuration (mixed-action baseline)',
      riskClass: 'read',
      mutationKind: 'none',
      surfaceBindings: [...cli(['cts tree config'])],
      objectRelevance: 'none',
      packageRelevance: 'none',
      transportRelevance: 'none',
      sideEffects: [],
      evidence: [
        ev(
          'cli',
          'packages/adt-cli/src/lib/commands/cts/tree/config.ts',
          'treeConfigCommand',
        ),
      ],
      confidence: 'source-backed',
      notes:
        'Present because cts tree config is mixed-action; the --edit invocation is inventoried separately as a write.',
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
  ];
