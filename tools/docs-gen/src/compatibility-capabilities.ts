/**
 * Explicit typed object-lifecycle capabilities used by the compatibility
 * matrix. These entries are not a marketing list: each one names the concrete
 * implementation evidence that must remain present, and the matrix regression
 * test checks those source markers.
 */

export const LIFECYCLE_OPERATIONS = [
  'read',
  'write',
  'create',
  'delete',
  'activate',
] as const;

export type LifecycleOperation = (typeof LIFECYCLE_OPERATIONS)[number];
export type CompatibilitySurface = 'cli' | 'mcp' | 'sdk' | 'rest' | 'tui';

export interface CapabilityEvidenceRef {
  readonly file: string;
  readonly symbol: string;
  readonly note?: string;
}

export interface TypedObjectCapability {
  readonly objectType: string;
  readonly operations: readonly LifecycleOperation[];
  readonly evidence: readonly CapabilityEvidenceRef[];
  readonly note: string;
}

const ALL = LIFECYCLE_OPERATIONS;
const CRUD_WITHOUT_WRITE = [
  'read',
  'create',
  'delete',
  'activate',
] as const satisfies readonly LifecycleOperation[];

function builderEvidence(
  file: string,
  symbol: string,
  command: string,
): readonly CapabilityEvidenceRef[] {
  return [
    {
      file,
      symbol,
      note: `Typed Commander group built by buildObjectCrudCommands for \`${command}\`.`,
    },
    {
      file: 'packages/adt-cli/src/lib/commands/object/builder.ts',
      symbol: 'buildObjectCrudCommands',
      note: 'Builder owns the typed create/read/write/activate/delete command implementations.',
    },
  ];
}

/**
 * Native typed CLI lifecycle operations. Generic `adt get` and `adt source`
 * are deliberately absent here; the matrix reports those separately as
 * fallback support.
 */
export const CLI_TYPED_OBJECT_CAPABILITIES: readonly TypedObjectCapability[] = [
  {
    objectType: 'CLAS',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/object/class.ts',
      'classCommand',
      'adt class',
    ),
    note: 'Typed class CRUD command group.',
  },
  {
    objectType: 'PROG',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/object/program.ts',
      'programCommand',
      'adt program',
    ),
    note: 'Typed program CRUD command group.',
  },
  {
    objectType: 'INTF',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/object/interface.ts',
      'interfaceCommand',
      'adt interface',
    ),
    note: 'Typed interface CRUD command group.',
  },
  {
    objectType: 'INCL',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/object/include.ts',
      'includeCommand',
      'adt include',
    ),
    note: 'Typed include CRUD command group.',
  },
  {
    objectType: 'PROG/I',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/object/include.ts',
      'includeCommand',
      'adt include',
    ),
    note: 'ADT include subtype handled by the typed include command group.',
  },
  {
    objectType: 'FUGR',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/function/group.ts',
      'functionGroupCommand',
      'adt function group',
    ),
    note: 'Typed function-group CRUD command group.',
  },
  {
    objectType: 'FUGR/FF',
    operations: ALL,
    evidence: [
      {
        file: 'packages/adt-cli/src/lib/commands/function/module.ts',
        symbol: 'functionModuleCommand',
        note: 'Explicit function-module create/read/write/activate/delete command implementation.',
      },
    ],
    note: 'Typed function-module lifecycle commands.',
  },
  {
    objectType: 'DEVC',
    operations: CRUD_WITHOUT_WRITE,
    evidence: [
      {
        file: 'packages/adt-cli/src/lib/commands/package/index.ts',
        symbol: 'createPackageCommand',
        note: 'Package command group registration.',
      },
      {
        file: 'packages/adt-cli/src/lib/commands/package/create.ts',
        symbol: 'packageCreateCommand',
        note: 'Package create implementation.',
      },
      {
        file: 'packages/adt-cli/src/lib/commands/package/get.ts',
        symbol: 'packageGetCommand',
        note: 'Package read implementation.',
      },
      {
        file: 'packages/adt-cli/src/lib/commands/package/delete.ts',
        symbol: 'packageDeleteCommand',
        note: 'Package delete implementation.',
      },
      {
        file: 'packages/adt-cli/src/lib/commands/package/activate.ts',
        symbol: 'packageActivateCommand',
        note: 'Package activate implementation.',
      },
    ],
    note: 'Typed package lifecycle; no package source-write operation exists.',
  },
  {
    objectType: 'DOMA',
    operations: CRUD_WITHOUT_WRITE,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/ddic/domain.ts',
      'domainCommand',
      'adt domain',
    ),
    note: 'Typed domain lifecycle. The command group has no source writer.',
  },
  {
    objectType: 'DTEL',
    operations: CRUD_WITHOUT_WRITE,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/ddic/dataelement.ts',
      'dataelementCommand',
      'adt dataelement',
    ),
    note: 'Typed data-element lifecycle. The command group has no source writer.',
  },
  {
    objectType: 'TABL',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/ddic/table.ts',
      'tableCommand',
      'adt table',
    ),
    note: 'Typed table CRUD command group.',
  },
  {
    objectType: 'TABL/DS',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/ddic/structure.ts',
      'structureCommand',
      'adt structure',
    ),
    note: 'Typed structure CRUD command group.',
  },
  {
    objectType: 'DDLS',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/cds/ddl.ts',
      'ddlCommand',
      'adt ddl',
    ),
    note: 'Typed DDL-source CRUD command group.',
  },
  {
    objectType: 'DCLS',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/cds/dcl.ts',
      'dclCommand',
      'adt dcl',
    ),
    note: 'Typed DCL-source CRUD command group.',
  },
  {
    objectType: 'BDEF',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/bdef/index.ts',
      'bdefCommand',
      'adt bdef',
    ),
    note: 'Typed behavior-definition CRUD command group.',
  },
  {
    objectType: 'ENHO',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/badi/index.ts',
      'badiCommand',
      'adt badi',
    ),
    note: 'Typed enhancement-object/BAdI CRUD command group.',
  },
  {
    objectType: 'SRVD',
    operations: ALL,
    evidence: builderEvidence(
      'packages/adt-cli/src/lib/commands/srvd/index.ts',
      'srvdCommand',
      'adt srvd',
    ),
    note: 'Typed service-definition CRUD command group.',
  },
  {
    objectType: 'SRVB',
    operations: CRUD_WITHOUT_WRITE,
    evidence: [
      {
        file: 'packages/adt-cli/src/lib/commands/srvb/index.ts',
        symbol: 'srvbCommand',
        note: 'Explicit service-binding create/read/activate/delete implementation; SRVB is metadata-only in this CLI slice.',
      },
    ],
    note: 'Typed service-binding lifecycle; no source-write operation exists.',
  },
];

/** Dedicated MCP object operations. Generic MCP tools are excluded by design. */
export const MCP_TYPED_OBJECT_CAPABILITIES: readonly TypedObjectCapability[] = [
  {
    objectType: 'DEVC',
    operations: CRUD_WITHOUT_WRITE,
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/create-package.ts',
        symbol: 'registerCreatePackageTool',
        note: 'Dedicated package create tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/get-package.ts',
        symbol: 'registerGetPackageTool',
        note: 'Dedicated package read tool.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed DEVC delete dispatch entry.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/activate-package.ts',
        symbol: 'registerActivatePackageTool',
        note: 'Dedicated package activation tool.',
      },
    ],
    note: 'Typed package lifecycle tools.',
  },
  {
    objectType: 'FUGR',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/function-tools.ts',
        symbol: 'registerGetFunctionGroupTool',
        note: 'Dedicated function-group read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/create-function-group.ts',
        symbol: 'registerCreateFunctionGroupTool',
        note: 'Dedicated function-group create tool.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed FUGR delete dispatch entry.',
      },
    ],
    note: 'Typed function-group create/read/delete tools.',
  },
  {
    objectType: 'FUGR/FF',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/function-tools.ts',
        symbol: 'registerGetFunctionTool',
        note: 'Dedicated function-module read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/create-function-module.ts',
        symbol: 'registerCreateFunctionModuleTool',
        note: 'Dedicated function-module create tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/delete-function-module.ts',
        symbol: 'registerDeleteFunctionModuleTool',
        note: 'Dedicated function-module delete tool.',
      },
    ],
    note: 'Typed function-module create/read/delete tools.',
  },
  {
    objectType: 'DOMA',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-domain.ts',
        symbol: 'registerGetDomainTool',
        note: 'Dedicated domain read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes DOMA.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed DOMA delete dispatch entry.',
      },
    ],
    note: 'Typed domain create/read/delete tools.',
  },
  {
    objectType: 'DTEL',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-data-element.ts',
        symbol: 'registerGetDataElementTool',
        note: 'Dedicated data-element read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes DTEL.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed DTEL delete dispatch entry.',
      },
    ],
    note: 'Typed data-element create/read/delete tools.',
  },
  {
    objectType: 'TABL',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-table.ts',
        symbol: 'registerGetTableTool',
        note: 'Dedicated table read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes TABL.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed TABL delete dispatch entry.',
      },
    ],
    note: 'Typed table create/read/delete tools.',
  },
  {
    objectType: 'TABL/DS',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-structure.ts',
        symbol: 'registerGetStructureTool',
        note: 'Dedicated structure read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes STRUCT, mapped here to TABL/DS.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed STRUCT delete dispatch entry, mapped here to TABL/DS.',
      },
    ],
    note: 'Typed structure create/read/delete tools.',
  },
  {
    objectType: 'INCL',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-include.ts',
        symbol: 'registerGetIncludeTool',
        note: 'Dedicated include read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes INCL.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed INCL delete dispatch entry.',
      },
    ],
    note: 'Typed include create/read/delete tools.',
  },
  {
    objectType: 'DDLS',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-cds-ddl.ts',
        symbol: 'registerGetCdsDdlTool',
        note: 'Dedicated DDL read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes DDLS.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed DDLS delete dispatch entry.',
      },
    ],
    note: 'Typed DDL create/read/delete tools.',
  },
  {
    objectType: 'DCLS',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-cds-dcl.ts',
        symbol: 'registerGetCdsDclTool',
        note: 'Dedicated DCL read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes DCLS.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed DCLS delete dispatch entry.',
      },
    ],
    note: 'Typed DCL create/read/delete tools.',
  },
  {
    objectType: 'BDEF',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-bdef.ts',
        symbol: 'registerGetBdefTool',
        note: 'Dedicated behavior-definition read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/create-bdef.ts',
        symbol: 'registerCreateBdefTool',
        note: 'Dedicated behavior-definition create tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/delete-bdef.ts',
        symbol: 'registerDeleteBdefTool',
        note: 'Dedicated behavior-definition delete tool.',
      },
    ],
    note: 'Typed behavior-definition create/read/delete tools.',
  },
  {
    objectType: 'ENHO',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-badi.ts',
        symbol: 'registerGetBadiTool',
        note: 'Dedicated BAdI/enhancement read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/create-badi.ts',
        symbol: 'registerCreateBadiTool',
        note: 'Dedicated BAdI create tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/delete-badi.ts',
        symbol: 'registerDeleteBadiTool',
        note: 'Dedicated BAdI delete tool.',
      },
    ],
    note: 'Typed enhancement/BAdI create/read/delete tools.',
  },
  {
    objectType: 'SRVD',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-srvd.ts',
        symbol: 'registerGetSrvdTool',
        note: 'Dedicated service-definition read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/create-srvd.ts',
        symbol: 'registerCreateSrvdTool',
        note: 'Dedicated service-definition create tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/delete-srvd.ts',
        symbol: 'registerDeleteSrvdTool',
        note: 'Dedicated service-definition delete tool.',
      },
    ],
    note: 'Typed service-definition create/read/delete tools.',
  },
  {
    objectType: 'SRVB',
    operations: ['read', 'create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/get-srvb.ts',
        symbol: 'registerGetSrvbTool',
        note: 'Dedicated service-binding read tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/create-srvb.ts',
        symbol: 'registerCreateSrvbTool',
        note: 'Dedicated service-binding create tool.',
      },
      {
        file: 'packages/adt-mcp/src/lib/tools/delete-srvb.ts',
        symbol: 'registerDeleteSrvbTool',
        note: 'Dedicated service-binding delete tool.',
      },
    ],
    note: 'Typed service-binding create/read/delete tools.',
  },
  {
    objectType: 'PROG',
    operations: ['create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes PROG.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed PROG delete dispatch entry.',
      },
    ],
    note: 'Typed program create/delete; reads use generic tools.',
  },
  {
    objectType: 'CLAS',
    operations: ['create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes CLAS.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed CLAS delete dispatch entry.',
      },
    ],
    note: 'Typed class create/delete; reads use generic tools.',
  },
  {
    objectType: 'INTF',
    operations: ['create', 'delete'],
    evidence: [
      {
        file: 'packages/adt-mcp/src/lib/tools/object-creation.ts',
        symbol: 'CREATE_OBJECT_TYPES',
        note: 'Machine-readable create type list includes INTF.',
      },
      {
        file: 'packages/adt-services/src/services/object-deletion/service.ts',
        symbol: 'DELETE_OBJECT_OPERATIONS',
        note: 'Typed INTF delete dispatch entry.',
      },
    ],
    note: 'Typed interface create/delete; reads use generic tools.',
  },
];
