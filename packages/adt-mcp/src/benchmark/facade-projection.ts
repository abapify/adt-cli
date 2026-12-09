/**
 * Benchmark-only optimized projection of the intent-based MCP facade.
 *
 * These descriptors are benchmark projection data, not the registration source
 * for production MCP tools. `sap_admin`, `sap_read`, `sap_search`,
 * `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and
 * `sap_transport` are implemented production tools and form the canonical
 * default MCP surface; the projection modeled here is an optimized compact
 * end-state schema-cost target for the same intent surface. The descriptors
 * exist so the benchmark can make surface-cost and round-trip assumptions
 * explicit instead of hand-waving them in prose. No implemented facade action
 * is projection-only; the projected coarse `gcts` administration action is
 * intentionally excluded and unimplemented. Coarse certificates/flp dispatch
 * and generic operation/parameters dispatch are deliberately absent because
 * they weaken validation and write-safety.
 */

export type JsonObject = Record<string, unknown>;

export interface ProjectedFacadeTool {
  name: string;
  description: string;
  inputSchema: JsonObject;
  execution: {
    taskSupport: 'forbidden';
  };
}

const connectionProperties: JsonObject = {
  baseUrl: {
    description: 'SAP system base URL (e.g. https://host:8000)',
    type: 'string',
  },
  client: {
    description: 'SAP client number',
    type: 'string',
  },
  username: {
    description: 'Username for basic auth',
    type: 'string',
  },
  password: {
    description: 'Password for basic auth',
    type: 'string',
  },
  systemId: {
    description:
      'Logical system id (resolved via the server multi-system configuration)',
    type: 'string',
  },
};

const targetProperties: JsonObject = {
  objectName: {
    description: 'ABAP object name',
    type: 'string',
  },
  objectType: {
    description: 'ABAP object type (for example PROG, CLAS, INTF, TABL)',
    type: 'string',
  },
  packageName: {
    description: 'ABAP package name',
    type: 'string',
  },
  transport: {
    description: 'Transport request number',
    type: 'string',
  },
};

function inputSchema(
  actions: readonly string[],
  properties: JsonObject,
): JsonObject {
  return {
    type: 'object',
    properties: {
      ...connectionProperties,
      ...properties,
      action: {
        description: 'Intent action to execute',
        type: 'string',
        enum: [...actions],
      },
    },
    required: ['action'],
    $schema: 'http://json-schema.org/draft-07/schema#',
  };
}

function projectedTool(
  name: string,
  description: string,
  actions: readonly string[],
  properties: JsonObject,
): ProjectedFacadeTool {
  return {
    name,
    description,
    inputSchema: inputSchema(actions, properties),
    execution: { taskSupport: 'forbidden' },
  };
}

function withRequired(
  tool: ProjectedFacadeTool,
  additionalRequired: readonly string[],
): ProjectedFacadeTool {
  const currentRequired = Array.isArray(tool.inputSchema.required)
    ? tool.inputSchema.required.filter(
        (value): value is string => typeof value === 'string',
      )
    : [];
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      required: [...new Set([...currentRequired, ...additionalRequired])],
    },
  };
}

export const PROJECTED_FACADE_ADMIN_TOOL = 'sap_admin';
export const PROJECTED_FACADE_ADMIN_ALIAS_NOTE =
  'The product plan names this final slot sap_admin/sap_manage; this projection chooses sap_admin. Renaming it to sap_manage would not materially change the comparison.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function projectedFacadeToolActions(
  tool: ProjectedFacadeTool,
): readonly string[] {
  const properties = isRecord(tool.inputSchema.properties)
    ? tool.inputSchema.properties
    : {};
  const action = isRecord(properties.action) ? properties.action : {};
  const values = action.enum;
  return Array.isArray(values) &&
    values.every((value): value is string => typeof value === 'string')
    ? values
    : [];
}

export const PROJECTED_FACADE_TOOLS: readonly ProjectedFacadeTool[] = [
  projectedTool(
    'sap_read',
    'Read SAP repository objects, source, structures, packages, and diagnostic inventory through one explicit read intent.',
    ['source', 'object', 'object_structure', 'package_overview', 'system_info'],
    {
      ...targetProperties,
      version: {
        description: 'Object version to read',
        type: 'string',
        enum: ['active', 'inactive'],
      },
      include: {
        description: 'Optional class include or source section',
        type: 'string',
      },
      method: {
        description: 'Optional method selector for class source reads',
        type: 'string',
      },
      maxBytes: {
        description: 'Maximum UTF-8 response size in bytes',
        type: 'integer',
        exclusiveMinimum: 0,
      },
    },
  ),
  withRequired(
    projectedTool(
      'sap_search',
      'Search SAP repository objects, object source, and packages through one explicit search intent.',
      ['objects', 'object_source', 'packages'],
      {
        query: {
          description: 'Search query or regular expression',
          type: 'string',
        },
        ...targetProperties,
        maxResults: {
          description: 'Maximum number of results',
          type: 'integer',
          exclusiveMinimum: 0,
        },
      },
    ),
    ['query'],
  ),
  projectedTool(
    'sap_write',
    'Create or mutate repository objects, source, and checked-in serialized files through one explicitly authorized write intent.',
    [
      'create_object_with_source',
      'update_source',
      'edit_method',
      'delete_object',
      'clone_object',
      'checkin_dry_run',
      'checkin_apply',
    ],
    {
      ...targetProperties,
      description: {
        description: 'Short object description',
        type: 'string',
      },
      sourceCode: {
        description: 'ABAP source to write',
        type: 'string',
      },
      methodName: {
        description: 'Method name for a method-scoped edit',
        type: 'string',
      },
      sourceObjectName: {
        description: 'Source object name for clone_object',
        type: 'string',
      },
      sourceObjectType: {
        description: 'Source object type for clone_object',
        type: 'string',
      },
      targetObjectName: {
        description: 'Target object name for clone_object',
        type: 'string',
      },
      targetDescription: {
        description: 'Optional target description for clone_object',
        type: 'string',
      },
      targetPackage: {
        description: 'Optional target package for clone_object',
        type: 'string',
      },
      sourceDir: {
        description: 'Local serialized source directory for checkin',
        type: 'string',
      },
      lintBeforeWrite: {
        description: 'Run the local lint gate before writing',
        type: 'boolean',
      },
    },
  ),
  projectedTool(
    'sap_activate',
    'Activate one object, a batch of objects, or a package through one explicit activation intent.',
    ['object', 'objects', 'package'],
    {
      ...targetProperties,
      objects: {
        description: 'Objects to activate in batch mode',
        type: 'array',
        items: {
          type: 'object',
          properties: {
            objectType: { type: 'string' },
            objectName: { type: 'string' },
          },
          required: ['objectType', 'objectName'],
        },
      },
    },
  ),
  projectedTool(
    'sap_quality',
    'Run syntax checks, ATC, ABAP Unit tests, local lint, lint fixing, and rule listing through one explicitly authorized quality intent.',
    [
      'syntax_check',
      'atc_run',
      'unit_tests',
      'lint',
      'lint_and_fix',
      'list_rules',
    ],
    {
      ...targetProperties,
      objects: {
        description: 'Object targets for batch quality execution',
        type: 'array',
        items: {
          type: 'object',
          properties: {
            objectType: { type: 'string' },
            objectName: { type: 'string' },
          },
          required: ['objectType', 'objectName'],
        },
      },
      coverage: {
        description: 'Collect AUnit coverage when supported',
        type: 'boolean',
      },
      variant: {
        description: 'ATC check variant',
        type: 'string',
      },
    },
  ),
  projectedTool(
    'sap_transport',
    'End-state projection for transport inspection, creation, release, reassignment, update, and task management through one explicit transport intent. Release, reassign, update, and destructive delete are implemented production facade actions; broader task management beyond the modeled intent surface is deliberately unimplemented and fails closed.',
    [
      'inspect_current',
      'list',
      'inspect',
      'objects',
      'metadata',
      'create_task',
      'create_request_with_task',
      'update',
      'delete',
      'release',
      'reassign',
    ],
    {
      ...targetProperties,
      owner: {
        description: 'Transport owner or task owner',
        type: 'string',
      },
      status: {
        description: 'Transport status filter',
        type: 'string',
      },
      description: {
        description: 'Transport description',
        type: 'string',
      },
      target: {
        description: 'Transport target system',
        type: 'string',
      },
      releaseAll: {
        description: 'Release all modifiable tasks before the request',
        type: 'boolean',
      },
      newOwner: {
        description: 'SAP username of the new transport owner',
        type: 'string',
      },
      recursive: {
        description: 'Also reassign all modifiable tasks',
        type: 'boolean',
      },
    },
  ),
  projectedTool(
    'sap_navigate',
    'Resolve definitions and analyze references, callers, callees, impact, and type hierarchy through one navigation intent.',
    [
      'definition',
      'references',
      'callers',
      'callees',
      'impact',
      'type_hierarchy',
    ],
    {
      ...targetProperties,
      parentObjectName: {
        description: 'Parent object for nested symbol navigation',
        type: 'string',
      },
      parentObjectType: {
        description: 'Parent object type for nested symbol navigation',
        type: 'string',
      },
      maxResults: {
        description: 'Maximum number of navigation results',
        type: 'integer',
        exclusiveMinimum: 0,
      },
    },
  ),
  projectedTool(
    PROJECTED_FACADE_ADMIN_TOOL,
    'End-state projection for connecting, disconnecting, inspecting systems, and administering ancillary SAP services through one explicit administration intent. The production implementation covers exactly the connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, flp_get_tile, certificates_list_pses, certificates_list, certificates_upload, certificates_delete, rfc, gcts_list_repos, gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, and gcts_delete_branch actions. Coarse gcts and generic operation/parameters dispatch are deliberately unimplemented in production and absent from the typed projection coverage model, while unlisted mutating gCTS operations fail closed.',
    [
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
    ],
    {
      scope: {
        description:
          'System information scope for the implemented system_info projection action',
        type: 'string',
        enum: ['session', 'system', 'both'],
      },
      filter: {
        description:
          'Workspace title substring filter for the implemented discovery projection action',
        type: 'string',
      },
      catalogId: {
        description:
          'Optional non-empty catalog id for the implemented typed flp_list_tiles projection action',
        type: 'string',
        minLength: 1,
      },
      tileId: {
        description:
          'Required non-empty CHIP id for the implemented typed flp_get_tile projection action',
        type: 'string',
        minLength: 1,
      },
      context: {
        description:
          'Required non-empty STRUST PSE context for the implemented typed certificates_list, certificates_upload, and certificates_delete actions',
        type: 'string',
        minLength: 1,
      },
      applic: {
        description:
          'Required non-empty STRUST PSE application for the implemented typed certificates_list, certificates_upload, and certificates_delete actions',
        type: 'string',
        minLength: 1,
      },
      pem: {
        description:
          'Required non-empty PEM certificate text for the implemented typed certificates_upload action only',
        type: 'string',
        minLength: 1,
      },
      certId: {
        description:
          'Required non-empty certificate id for the implemented typed certificates_delete action only',
        type: 'string',
        minLength: 1,
      },
      functionModule: {
        description:
          'Required non-empty RFC function module name for the implemented typed rfc action only',
        type: 'string',
        minLength: 1,
      },
      rid: {
        description:
          'Required non-empty gCTS repository id for the implemented typed gcts_get_repo, gcts_list_branches, gcts_log, gcts_config_get, gcts_config_list, gcts_config_set, gcts_config_unset, gcts_create_branch, gcts_checkout_branch, gcts_switch_branch, gcts_create_repo, gcts_clone_repo, gcts_delete_repo, gcts_pull, gcts_commit, gcts_push, and gcts_delete_branch actions; except the exact commit no-corrnr package fallback, ancillary-service routing input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      key: {
        description:
          'Required non-empty gCTS repository configuration key for the implemented typed gcts_config_get, gcts_config_set, and gcts_config_unset actions; ancillary-service routing input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      value: {
        description:
          'Required non-empty secret-sensitive gCTS repository configuration value for the implemented typed gcts_config_set action only; rejected by gcts_config_unset and never copied into write-safety or audit evidence',
        type: 'string',
        minLength: 1,
      },
      name: {
        description:
          'Required non-empty branch name for the implemented typed gcts_create_branch and gcts_delete_branch actions; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      branch: {
        description:
          'Required non-empty branch name for the implemented typed gcts_checkout_branch action only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      target: {
        description:
          'Required non-empty target branch for the implemented typed gcts_switch_branch action only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      currentBranch: {
        description:
          'Optional non-empty current branch override for the implemented typed gcts_checkout_branch and gcts_switch_branch actions only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      url: {
        description:
          'Required non-empty Git repository URL for the implemented typed gcts_create_repo action only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      vsid: {
        description:
          'Optional non-empty virtual system id for the implemented typed gcts_create_repo action only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      startingFolder: {
        description:
          'Optional non-empty repository start directory for the implemented typed gcts_create_repo action only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        minLength: 1,
      },
      vcsToken: {
        description:
          'Optional non-empty secret-sensitive VCS token for the implemented typed gcts_create_repo action only; never copied into write-safety or audit evidence',
        type: 'string',
        minLength: 1,
      },
      role: {
        description:
          'Optional repository role for the implemented typed gcts_create_repo action only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        enum: ['SOURCE', 'TARGET'],
      },
      type: {
        description:
          'Optional repository type for the implemented typed gcts_create_repo action only; ancillary-service invocation input rather than SAP object/package/transport evidence',
        type: 'string',
        enum: ['GITHUB', 'GIT'],
      },
      message: {
        description:
          'Optional non-empty commit message for the implemented typed gcts_commit action only; commit metadata rather than write-safety or audit input evidence',
        type: 'string',
        minLength: 1,
      },
      description: {
        description:
          'Optional non-empty long commit description for the implemented typed gcts_commit action only; commit metadata rather than write-safety or audit input evidence',
        type: 'string',
        minLength: 1,
      },
      corrnr: {
        description:
          'Optional non-empty transport number for the implemented typed gcts_commit action only; mutually exclusive with devc and exact transport policy evidence',
        type: 'string',
        minLength: 1,
      },
      devc: {
        description:
          'Optional non-empty ABAP package for the implemented typed gcts_commit action only; mutually exclusive with corrnr and exact package policy evidence only when corrnr is absent',
        type: 'string',
        minLength: 1,
      },
      localOnly: {
        description:
          'Optional create-local-only flag for the implemented typed gcts_create_branch action only',
        type: 'boolean',
      },
      symbolic: {
        description:
          'Optional symbolic-ref flag for the implemented typed gcts_create_branch action only',
        type: 'boolean',
      },
      peeled: {
        description:
          'Optional peeled-ref flag for the implemented typed gcts_create_branch action only',
        type: 'boolean',
      },
      parameters: {
        description:
          'Object-valued RFC parameter map for the implemented typed rfc action; generic operation/parameters dispatch is deliberately absent because it weakens validation and write-safety',
        type: 'object',
      },
    },
  ),
];
